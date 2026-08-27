from pathlib import Path
import hashlib
import json
import onnx

model_path = Path(__file__).resolve().parents[1] / "assets" / "models" / "kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx"
model = onnx.load_model(model_path, load_external_data=False)

def tensor_shape(value_info):
    shape = []
    for dim in value_info.type.tensor_type.shape.dim:
        shape.append(dim.dim_value if dim.HasField("dim_value") else dim.dim_param or "dynamic")
    return shape

payload = {
    "file": model_path.name,
    "size_bytes": model_path.stat().st_size,
    "sha256": hashlib.sha256(model_path.read_bytes()).hexdigest(),
    "ir_version": model.ir_version,
    "opset": [{"domain": item.domain or "ai.onnx", "version": item.version} for item in model.opset_import],
    "inputs": [{"name": value.name, "shape": tensor_shape(value), "element_type": value.type.tensor_type.elem_type} for value in model.graph.input],
    "outputs": [{"name": value.name, "shape": tensor_shape(value), "element_type": value.type.tensor_type.elem_type} for value in model.graph.output],
    "node_count": len(model.graph.node),
    "operator_counts": {},
}
for node in model.graph.node:
    payload["operator_counts"][node.op_type] = payload["operator_counts"].get(node.op_type, 0) + 1
print(json.dumps(payload, indent=2, ensure_ascii=False))
