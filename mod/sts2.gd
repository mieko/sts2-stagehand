extends Node
## Adapter-local callbacks expose plain managed game models to the generic bridge.

const Stagehand = preload("stagehand/bridge.gd")

var read_callback: Callable
var request_callback: Callable
var inspect_callback: Callable
var select_card_callback: Callable
var frame_callback: Callable
var workflow_callback: Callable
var _bridge: Node
var _service: RefCounted


func configure(bridge: Node) -> String:
	_bridge = bridge
	_service = bridge.expose(
		"Sts2",
		self,
		{
			"version": "2",
			"operations": {
				"request": Stagehand.handler(request),
				"state": state,
				"inspect": Stagehand.handler(inspect_state),
				"select_card": Stagehand.handler(select_card),
				"operate": Stagehand.handler(operate),
				"operation": Stagehand.handler(operation),
			},
			"observe": observe,
			"events": ["changed"],
		},
	)
	return _service.id


func observe() -> Variant:
	return _decode(read_callback.call())


func state() -> Variant:
	return observe()


func request(params: Dictionary, _caller: Object) -> Variant:
	return _decode(request_callback.call(JSON.stringify(params)))


func operate(params: Dictionary, _caller: Object) -> Variant:
	return _decode(workflow_callback.call(JSON.stringify({ "command": "start", "args": params })))


func operation(params: Dictionary, _caller: Object) -> Variant:
	return _decode(
		workflow_callback.call(
			JSON.stringify({ "command": "status", "operation": params.get("operation", "") })
		)
	)


func select_card(params: Dictionary, _caller: Object) -> Variant:
	return _decode(select_card_callback.call(JSON.stringify(params)))


func inspect_state(params: Dictionary, _caller: Object) -> Variant:
	return _decode(inspect_callback.call(JSON.stringify(params)))


func _decode(text: String) -> Variant:
	var value: Variant = JSON.parse_string(text)
	if value is Dictionary and value.has("error"):
		return _bridge.fail(-32040, str(value.error))
	return value


func _process(_delta: float) -> void:
	if frame_callback.is_valid() and _service != null:
		var revision: String = frame_callback.call()
		if not revision.is_empty():
			_service.publish("changed", { "revision": revision })
