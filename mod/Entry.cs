using Godot;
using MegaCrit.Sts2.Core.Modding;
using System.Reflection;
using System.Text.Json;

namespace Stagehand.Sts2;

[ModInitializer(nameof(Init))]
public static class Entry
{
    private static readonly string LaunchToken = ConnectionSettings.NewToken();

    private static ConnectionSettings _settings = new();
    private static Session? _session;
    private static string? _failure;

    private static string DataDirectory => System.IO.Path.Combine(OS.GetUserDataDir(), "RuntimeControl");
    private static string SettingsFile => System.IO.Path.Combine(DataDirectory, "settings.json");
    private static string ConnectionFile => System.IO.Path.Combine(DataDirectory, "connection.json");
    public static object? Information => _session is { } session ? new
    {
        Version = typeof(Entry).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion,
#if !STAGEHAND_WORKSHOP
        DeveloperMode = session.Settings.DeveloperMode,
#endif
        session.Details.Resources
    } : null;

    private sealed record Session(Node Bridge, Sts2Host Host, ConnectionSettings Settings, int Port, ConnectionDetails Details);

    public static void Init()
    {
        var tree = (SceneTree)Engine.GetMainLoop();
        StagehandSettingsPanel.Install(tree,
            () => new(_settings, _session?.Details.Url, _session?.Settings.DeveloperMode, _failure),
            settings => Apply(tree, settings));
        tree.Connect(SceneTree.SignalName.ProcessFrame, Callable.From(() => Initialize(tree)),
            (uint)GodotObject.ConnectFlags.OneShot);
    }

    private static void Initialize(SceneTree tree)
    {
        try
        {
            System.IO.Directory.CreateDirectory(DataDirectory);
            System.IO.File.Delete(ConnectionFile);
            _settings = ConnectionSettings.Load(SettingsFile);
            var effective = EffectiveSettings(_settings);
            if (effective.Enabled)
                ChangeSession(tree, effective);

            _failure = null;
        }
        catch (Exception error)
        {
            _failure = error.GetBaseException().Message;
            GD.PushWarning("Stagehand initialization failed: " + _failure);
        }
    }

    private static string? Apply(SceneTree tree, ConnectionSettings settings)
    {
        // Retry startup from disk. A failed settings load may have left only defaults in memory.
        if (_failure != null && settings == _settings)
        {
            Initialize(tree);
            return _failure;
        }

        try
        {
            settings.Validate();
            var effective = EffectiveSettings(settings);
            var unchanged = _session?.Settings == effective || (_session == null && !effective.Enabled);
            if (unchanged)
            {
                if (settings != _settings)
                    settings.Save(SettingsFile);
            }
            else
            {
                if (_session?.Host.ActionInProgress == true)
                    return "Finish the current gameplay action before applying changes.";

                ChangeSession(tree, effective, settings);
            }

            _settings = settings;
            _failure = null;
            return null;
        }
        catch (Exception error)
        {
            return "Could not apply settings: " + error.Message;
        }
    }

    private static void ChangeSession(SceneTree tree, ConnectionSettings effective, ConnectionSettings? save = null)
    {
        var previous = _session;
        Session? next = null;
        previous?.Bridge.Call("stop");
        try
        {
            if (effective.Enabled)
                next = Start(tree, effective);

            PublishConnection(next);
            save?.Save(SettingsFile);
        }
        catch
        {
            Close(next?.Bridge);
            Restore(previous);
            throw;
        }

        _session = next;
        previous?.Bridge.QueueFree();
        if (next != null)
        {
            GD.Print("STAGEHAND_READY ", next.Port);
            GD.Print("STAGEHAND_CONNECTION ", ConnectionFile);
        }
    }

    private static void Restore(Session? previous)
    {
        try
        {
            if (previous != null)
                Listen(previous.Bridge, previous.Settings.Address, previous.Port, previous.Details.Token);

            PublishConnection(previous);
        }
        catch (Exception error)
        {
            Close(previous?.Bridge);
            _session = null;
            _failure = error.GetBaseException().Message;
            GD.PushWarning("Could not restore the previous Stagehand connection: " + _failure);
            throw new InvalidOperationException("The previous Stagehand connection could not be restored.", error);
        }
    }

    private static Session Start(SceneTree tree, ConnectionSettings settings)
    {
        Node? bridge = null;
        try
        {
            bridge = GD.Load<GDScript>("res://RuntimeControl/stagehand/bridge.gd").New().As<Node>();
            bridge.Name = "Stagehand";
            bridge.Set("app_name", "Slay the Spire 2");
            tree.Root.AddChild(bridge);
            Check((Error)bridge.Call("serve_client", "res://RuntimeControl/game.md",
                "res://RuntimeControl/client.mjs", "res://RuntimeControl/api.md",
                "res://RuntimeControl/client.d.mts", "res://RuntimeControl/stagehand.d.mts")
                .AsInt32(), "discovery assets");
            if (settings.ToolsEnabled)
            {
                var available = bridge.Call("configuration").AsGodotDictionary()["available"].AsGodotArray();
                if (available.Contains("script") != ConnectionSettings.IncludesScript)
                    throw new InvalidOperationException("Install the matching Stagehand DLL and PCK together");

                string[] features = ConnectionSettings.IncludesScript
                    ? available.Select(name => name.AsString()).ToArray()
                    : ["scene", "object.read", "screen", "input", "conditions", "record.properties"];
                Check((Error)bridge.Call("enable", Variant.From(features)).AsInt32(), "Stagehand features");
            }
            var host = Sts2Host.Install(bridge, tree);
            var token = settings.UsesToken
                ? string.IsNullOrEmpty(settings.AccessToken) ? LaunchToken : settings.AccessToken
                : null;

            Listen(bridge, settings.Address, settings.Port, token);

            var port = bridge.Call("get_port").AsInt32();
            var url = ConnectionOrigin(settings.Address, port);
            var details = new ConnectionDetails(url, token,
                new Resources(url + "/api.md", url + "/game.md", url + "/client.mjs",
                    url + "/client.d.mts", url + "/stagehand.d.mts"));
            return new Session(bridge, host, settings, port, details);
        }
        catch
        {
            Close(bridge);
            throw;
        }
    }

    private static void Listen(Node bridge, string address, int port, string? token)
    {
        var result = token == null ? bridge.Call("start_local", port) : bridge.Call("start", token, port, address);
        Check((Error)result.AsInt32(), "listener");
    }

    private static void Close(Node? bridge)
    {
        if (bridge == null || !GodotObject.IsInstanceValid(bridge))
            return;

        bridge.Call("stop");
        bridge.QueueFree();
    }

    private static ConnectionSettings EffectiveSettings(ConnectionSettings result)
    {
        if (OS.HasEnvironment("STAGEHAND_PORT"))
            result = result with
            {
                Port = int.Parse(OS.GetEnvironment("STAGEHAND_PORT"))
            };

        if (OS.HasEnvironment("STAGEHAND_LISTEN"))
            result = result with
            {
                ListenAddress = OS.GetEnvironment("STAGEHAND_LISTEN")
            };

#if !STAGEHAND_WORKSHOP
        if (OS.HasEnvironment("STAGEHAND_DEVELOPER"))
            result = result with { DeveloperMode = bool.Parse(OS.GetEnvironment("STAGEHAND_DEVELOPER")) };
#endif

        if (OS.HasEnvironment("STAGEHAND_TOKEN"))
        {
            var token = OS.GetEnvironment("STAGEHAND_TOKEN");
            result = result with { RequireAccessToken = token.Length > 0, AccessToken = token };
        }

        result.Validate();
        return result.UsesToken && !string.IsNullOrEmpty(result.AccessToken)
            ? result : result with { AccessToken = null };
    }

    private sealed record Resources(string ApiDocs, string GameDocs, string JsEntrypoint,
        string Types, string StagehandTypes);
    private sealed record ConnectionDetails(string Origin, string? Token, Resources Resources)
    {
        public string Url => ConnectionSettings.ConnectionUrl(Origin, Token);
    }

    private static string ConnectionOrigin(string address, int port)
    {
        var host = address switch
        {
            "localhost" or "*" => "localhost",
            "0.0.0.0" => "127.0.0.1",
            "::" => "::1",
            _ => address
        };
        return $"http://{(host.Contains(':') ? $"[{host}]" : host)}:{port}";
    }

    private static void PublishConnection(Session? session)
    {
        if (session == null)
        {
            System.IO.File.Delete(ConnectionFile);
            return;
        }

        var details = session.Details;
        var options = new FileStreamOptions { Mode = FileMode.Create, Access = System.IO.FileAccess.Write };
        if (!OperatingSystem.IsWindows())
            options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;

        using var stream = new StreamWriter(System.IO.File.Open(ConnectionFile, options));
        stream.Write(JsonSerializer.Serialize(new { details.Url, details.Resources }, new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        }));
    }

    private static void Check(Error error, string operation)
    {
        if (error != Error.Ok)
            throw new InvalidOperationException($"Stagehand {operation}: {error}");
    }
}
