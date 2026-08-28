from pathlib import Path
import json
import time
import tracemalloc

import numpy as np
import onnxruntime as ort

model_path = Path(__file__).resolve().parents[1] / "assets" / "models" / "kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx"

tracemalloc.start()
started = time.perf_counter()
session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
session_created_ms = (time.perf_counter() - started) * 1000
input_names = [item.name for item in session.get_inputs()]
inputs = {
    "bin_input": np.zeros((1, 22, 19, 19), dtype=np.float32),
    "global_input": np.zeros((1, 19), dtype=np.float32),
}
for _ in range(2):
    session.run(["policy", "value"], inputs)
iterations = 5
started = time.perf_counter()
for _ in range(iterations):
    outputs = session.run(["policy", "value"], inputs)
elapsed_ms = (time.perf_counter() - started) * 1000
_, peak_bytes = tracemalloc.get_traced_memory()
policy, value = outputs
payload = {
    "provider": session.get_providers(),
    "inputs": input_names,
    "session_created_ms": round(session_created_ms, 2),
    "average_inference_ms": round(elapsed_ms / iterations, 2),
    "policy_shape": list(policy.shape),
    "value_shape": list(value.shape),
    "python_tracemalloc_peak_bytes": peak_bytes,
}
print(json.dumps(payload, indent=2))
