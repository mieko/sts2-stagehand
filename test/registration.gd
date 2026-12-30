extends SceneTree

const Stagehand = preload("stagehand/bridge.gd")

var messages: Array = []


func callback(message: String) -> String:
	messages.append(JSON.parse_string(message))
	return JSON.stringify({ "operation": "fixture:operation", "status": "accepted" })


func _initialize() -> void:
	_check.call_deferred()


func _check() -> void:
	var host := Stagehand.new()
	root.add_child(host)
	var adapter = load("res://sts2.gd").new()
	adapter.workflow_callback = callback
	adapter.select_card_callback = callback
	var handle: String = adapter.configure(host)
	var service: Dictionary = host._describe(handle)
	assert(service.label == "Sts2" and service.contract == "Sts2" and service.version == "2")
	assert(service.operationInfo.state.signature.parameters.is_empty())
	assert("selectCard" in service.operations)

	var entry: Dictionary = host._objects[handle]
	var accepted = entry.operations.operate.invoke(
		{ "kind": "playCards", "plays": ["Strike"], "humanDelayMs": 400.0 },
		null,
	)
	assert(accepted.operation == "fixture:operation")
	assert(messages[0].command == "start" and messages[0].args.kind == "playCards")
	assert(messages[0].args.humanDelayMs == 400.0)

	entry.operations.operation.invoke({ "operation": "fixture:operation" }, null)
	assert(messages[1] == { "command": "status", "operation": "fixture:operation" })
	# Even malformed status parameters cannot select the mutation callback branch.
	entry.operations.operation.invoke({ "kind": "playCards", "plays": ["Strike"] }, null)
	assert(messages[2] == { "command": "status", "operation": "" })

	entry.operations.selectCard.invoke({ "card": "card:1" }, null)
	assert(messages[3] == { "card": "card:1" })
	adapter.free()
	host.free()
	print("StS registration: service discovery, operation acceptance and status routing passed")
	quit()
