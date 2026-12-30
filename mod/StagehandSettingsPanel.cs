using System.Reflection;
using Godot;
using MegaCrit.Sts2.Core.Nodes.CommonUi;
using MegaCrit.Sts2.Core.Nodes.Screens.Settings;

namespace Stagehand.Sts2;

internal static class StagehandSettingsPanel
{
    private const int CloneScripts = (int)Node.DuplicateFlags.Scripts;
    private static readonly FieldInfo? TabsField = typeof(NSettingsTabManager)
        .GetField("_tabs", BindingFlags.Instance | BindingFlags.NonPublic);

    internal sealed record State(ConnectionSettings Saved, string? Url, bool? ActiveDeveloperMode, string? Failure);

    public static void Install(SceneTree tree, Func<State> read, Func<ConnectionSettings, string?> apply)
    {
        tree.NodeAdded += node =>
        {
            if (node is not NSettingsTabManager manager)
                return;

            manager.Ready += () =>
            {
                try { AddTab(manager, read, apply); }
                catch (Exception error) { GD.PushWarning("Could not add Stagehand settings: " + error.Message); }
            };
        };
    }

    private static void AddTab(NSettingsTabManager manager, Func<State> read, Func<ConnectionSettings, string?> apply)
    {
        if (TabsField?.GetValue(manager) is not Dictionary<NSettingsTab, NSettingsPanel> tabs || tabs.Count == 0)
            throw new InvalidOperationException("The game settings tab layout is unavailable");

        var (originalTab, originalPanel) = tabs.First();
        var tickbox = GD.Load<PackedScene>("res://scenes/screens/settings_tickbox.tscn");
        var nativeToggle = Descendants(originalPanel.Content).OfType<NTickbox>().First();
        var row = (Control)nativeToggle.GetParent();
        var tickboxScript = GD.Load<Script>("res://src/Core/Nodes/CommonUi/NTickbox.cs");
        var button = Descendants(originalPanel).OfType<NOpenModdingScreenButton>().Single();
        var divider = originalPanel.Content.GetChildren().OfType<ColorRect>().First();

        var panel = (NSettingsPanel)originalPanel.Duplicate(CloneScripts);
        panel.Name = "StagehandPanel";
        panel.Hide();
        var content = panel.GetNode<VBoxContainer>(originalPanel.GetPathTo(originalPanel.Content));
        foreach (var child in panel.GetChildren())
            if (child != content)
                child.Free();

        foreach (var child in content.GetChildren())
            child.Free();

        BuildForm(panel, content,
            () => Attach<NTickbox>(tickbox.Instantiate<Control>(), tickboxScript),
            CreateButton(button),
            row, divider, read, apply);
        originalPanel.GetParent().AddChild(panel);

        var tab = (NSettingsTab)originalTab.Duplicate(CloneScripts);
        tab.Name = "Stagehand";
        if (tab.GetNodeOrNull<TextureRect>("TabImage")?.Material is ShaderMaterial material)
            tab.GetNode<TextureRect>("TabImage").Material = (ShaderMaterial)material.Duplicate();

        manager.AddChild(tab);
        tab.SetLabel("Stagehand");
        tab.Deselect();
        PlaceTab(manager, tabs.Keys.ToArray(), tab);
        tabs.Add(tab, panel);
        tab.Released += _ => manager.Call("SwitchTabTo", tab);
    }

    private static void PlaceTab(Control manager, NSettingsTab[] tabs, NSettingsTab added)
    {
        var first = tabs[0];
        var right = tabs[^1].Position.X + first.Size.X;
        var spacing = tabs.Length > 1 ? tabs[1].Position.X - first.Position.X : first.Size.X;
        added.Position = new Vector2(tabs[^1].Position.X + spacing, first.Position.Y);
        if (added.Position.X + first.Size.X <= manager.Size.X || manager.Size.X <= 0)
            return;

        // Keep the original row's occupied span when an extra tab would overflow.
        var width = (right - first.Position.X) / (tabs.Length + 1);
        var left = first.Position.X;
        foreach (var tab in tabs.Append(added))
        {
            tab.Position = new Vector2(left, first.Position.Y);
            tab.Size = new Vector2(width, tab.Size.Y);
            left += width;
        }
    }

    private static void BuildForm(NSettingsPanel panel, VBoxContainer content, Func<NTickbox> createTickbox,
        NSettingsButton action, Control template, ColorRect divider, Func<State> read,
        Func<ConnectionSettings, string?> apply)
    {
        var enabled = AddToggle("Enable Stagehand");
#if STAGEHAND_WORKSHOP
        var hint = AddRow("Clients can see hidden game state, take screenshots and play.");
#endif
        var remote = AddToggle("Allow Remote Connections");
#if !STAGEHAND_WORKSHOP
        var tools = AddToggle("Developer Mode", Colors.Khaki);
        var hint = AddRow("");
#endif
        var separator = (ColorRect)divider.Duplicate(0);
        content.AddChild(separator);
        var heading = AddRow("", action);
        var detail = AddRow("");
        var caption = action.GetNode<Label>("Label");
        hint.AddThemeColorOverride("default_color", new Color("d4d4c6"));

        enabled.Toggled += _ => Refresh();
        remote.Toggled += _ => Refresh();
#if !STAGEHAND_WORKSHOP
        tools.Toggled += _ => Refresh();
#endif
        panel.VisibilityChanged += () =>
        {
            if (!panel.IsVisibleInTree())
                return;

            // The native settings screen sizes its labels when it opens.
            var labelSize = template.GetNode<RichTextLabel>("Label").GetThemeFontSize("normal_font_size");
            foreach (var row in content.GetChildren().OfType<MarginContainer>())
            {
                var label = row.GetNode<RichTextLabel>("Label");
                var size = label == hint || label == detail ? labelSize * 3 / 4 : labelSize;
                label.AddThemeFontSizeOverride("normal_font_size", size);
            }

            LoadSettings();
        };

        action.Released += _ =>
        {
            var state = read();
            var draft = ReadDraft(state.Saved);
            if (draft == state.Saved && state.Url != null)
            {
                DisplayServer.ClipboardSet(detail.Text);
                caption.Text = "Copied";
                return;
            }

            var error = apply(draft);
            if (error == null)
                LoadSettings();
            else
                Refresh(error);
        };

        void LoadSettings()
        {
            var settings = read().Saved;
            enabled.IsTicked = settings.Enabled;
            remote.IsTicked = settings.AllowRemoteConnections;
#if !STAGEHAND_WORKSHOP
            tools.IsTicked = settings.DeveloperMode;
#endif
            Refresh();
        }

        ConnectionSettings ReadDraft(ConnectionSettings saved) => saved with
        {
            Enabled = enabled.IsTicked,
            AllowRemoteConnections = remote.IsTicked,
            RequireAccessToken = remote.IsTicked && saved.RequireAccessToken == false ? null : saved.RequireAccessToken,
#if !STAGEHAND_WORKSHOP
            DeveloperMode = tools.IsTicked,
#endif
        };

        void Refresh(string? error = null)
        {
            var state = read();
#if !STAGEHAND_WORKSHOP
            hint.Text = state.ActiveDeveloperMode switch
            {
                true when !state.Saved.DeveloperMode => "Enabled at launch. Clients can run code on this computer.",
                false when state.Saved.DeveloperMode => "Disabled at launch for this session.",
                _ => "Allows clients to run code on this computer."
            };
#endif
            var dirty = ReadDraft(state.Saved) != state.Saved;
            var show = dirty || state.Url != null || state.Failure != null;
            if (!show && action.HasFocus())
                enabled.GrabFocus();

            separator.Visible = show;
            heading.GetParent<Control>().Visible = show;
            if (dirty)
            {
                heading.Text = "Unsaved Changes";
                caption.Text = "Apply";
                detail.Text = error ?? (state.Url != null ? "Applying changes may disconnect clients." : "");
            }
            else if (state.Failure != null)
            {
                heading.Text = "Connection Failed";
                caption.Text = "Retry";
                detail.Text = error ?? state.Failure;
            }
            else
            {
                heading.Text = "Connection URL";
                caption.Text = "Copy";
                detail.Text = state.Url ?? "";
            }

            detail.GetParent<Control>().Visible = detail.Text.Length > 0;
            var isUrl = !dirty && state.Url != null;
            detail.AutowrapMode = isUrl ? TextServer.AutowrapMode.Arbitrary : TextServer.AutowrapMode.WordSmart;
            detail.AddThemeColorOverride("default_color", isUrl ? new Color("a5e4dd") : Colors.Khaki);
        }

        NTickbox AddToggle(string text, Color? color = null)
        {
            if (content.GetChildCount() > 0)
                content.AddChild(divider.Duplicate(0));

            var toggle = createTickbox();
            var label = AddRow(text, toggle);
            if (color is { } tint)
                label.AddThemeColorOverride("default_color", tint);

            return toggle;
        }

        RichTextLabel AddRow(string text, Control? control = null)
        {
            var row = (MarginContainer)template.Duplicate(0);
            var label = row.GetNode<RichTextLabel>("Label");
            foreach (var child in row.GetChildren())
                if (child != label)
                    child.Free();

            label.BbcodeEnabled = false;
            label.Text = text;
            if (control != null)
            {
                control.SizeFlagsHorizontal = Control.SizeFlags.ShrinkEnd;
                row.AddChild(control);
            }
            else
            {
                row.CustomMinimumSize = Vector2.Zero;
                label.FitContent = true;
                label.ScrollActive = false;
                label.AutowrapMode = TextServer.AutowrapMode.WordSmart;
                label.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
            }

            content.AddChild(row);
            return label;
        }
    }

    private static NSettingsButton CreateButton(NSettingsButton template)
    {
        // The settings screen connects the original Modding action. Clone just the control.
        var button = (NSettingsButton)template.Duplicate(CloneScripts);
        button.Show();
        button.Ready += () => button.Enable();
        return button;
    }

    private static T Attach<T>(Control control, Variant script) where T : Control
    {
        var id = control.GetInstanceId();
        control.SetScript(script);
        return GodotObject.InstanceFromId(id) as T
            ?? throw new InvalidOperationException($"The game could not create {typeof(T).Name}");
    }

    private static IEnumerable<Node> Descendants(Node root)
    {
        foreach (var child in root.GetChildren())
        {
            yield return child;
            foreach (var descendant in Descendants(child))
                yield return descendant;
        }
    }
}
