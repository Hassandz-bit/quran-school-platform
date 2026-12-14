"""Offline conversion of the pinned ArabicOCR-KHATT v2 checkpoint to a browser model.
Run from the checkout root. The application never loads Python or pickle files.
"""
from pathlib import Path
import hashlib
import json
import sys

import numpy as np
import onnx
import torch
from onnx import helper as h, numpy_helper as nh, TensorProto as T

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != "844cec071eb6233273637deea645314162a5a35814efc17ff128793b15ec24f3":
    raise ValueError("Unexpected checkpoint")
data = torch.load(source, map_location="cpu", weights_only=True)
weights = {k: v.numpy() for k, v in data["model"].items()}
nodes, params = [], []


def op(kind, *inputs, **attrs):
    out = "n" + str(len(nodes))
    nodes.append(h.make_node(kind, list(inputs), [out], **attrs))
    return out


def const(a):
    key = "w" + str(len(params))
    params.append(nh.from_array(np.asarray(a), name=key))
    return key


def matrix(a):
    # Per-output symmetric signed bytes. Float operators remain portable to WASM.
    scale = np.maximum(abs(a).max(axis=tuple(range(1, a.ndim))) / 127, np.float32(1e-10))
    packed = np.rint(a / scale.reshape((-1,) + (1,) * (a.ndim-1))).clip(-127, 127).astype("int8")
    return op("DequantizeLinear", const(packed), const(scale), const(np.zeros_like(scale, dtype="int8")), axis=0)


x = "ink"
for i, idx in enumerate([0, 5, 10, 13, 18, 21, 25]):
    conv = "cnn." + str(idx) + "."
    bn = "cnn." + str(idx+1) + "."
    w = weights[conv+"weight"]
    gain = weights[bn+"weight"] / np.sqrt(weights[bn+"running_var"] + 1e-5)
    bias = weights[bn+"bias"] + (weights[conv+"bias"] - weights[bn+"running_mean"]) * gain
    x = op("Conv", x, matrix(w * gain[:, None, None, None]), const(bias), pads=[int(i != 6)]*4)
    x = op("Relu", x)
    if i in [0, 1, 3, 5]:
        edge = int(i > 1)
        x = op("MaxPool", x, kernel_shape=[2, 2], strides=[2, 2-edge], pads=[0, edge]*2)

# Adaptive average pooling at a fixed height of five pixels, preserving dot positions.
zones = []
for start, end in [(0, 2), (1, 4), (3, 5)]:
    section = op("Slice", x, const([start]), const([end]), const([2]))
    zones.append(op("ReduceMean", section, axes=[2], keepdims=1))
x = op("Reshape", op("Concat", *zones, axis=2), const([1, 1536, -1]))
x = op("Transpose", x, perm=[2, 0, 1])
for layer in [0, 1]:
    def pair(key):
        # PyTorch i,f,g,o -> ONNX i,o,f,c
        def gate(suffix):
            a = weights[f"rnn.{key}_l{layer}{suffix}"]
            return np.concatenate([np.split(a, 4)[n] for n in [0, 3, 1, 2]])
        return np.stack([gate(""), gate("_reverse")])

    def lstm_weight(key):
        a = pair(key)
        return op("Reshape", matrix(a.reshape(-1, a.shape[2])), const(list(a.shape)))

    bias = np.concatenate([pair("bias_ih"), pair("bias_hh")], axis=1)
    x = op("LSTM", x, lstm_weight("weight_ih"), lstm_weight("weight_hh"), const(bias),
           hidden_size=384, direction="bidirectional")
    x = op("Reshape", x, const([-1, 1, 768] if layer == 0 else [-1, 768]))

x = op("MatMul", x, const(weights["fc.weight"].T))
x = op("Add", x, const(weights["fc.bias"]))
out = op("Softmax", x, axis=1)
graph = h.make_graph(nodes, "KHATT-v2", [h.make_tensor_value_info("ink", T.FLOAT, [1, 1, 96, "width"])],
                     [h.make_tensor_value_info(out, T.FLOAT, ["time", len(data["vocab"])])], params)
model = h.make_model(graph, opset_imports=[h.make_opsetid("", 17)], ir_version=9)
onnx.checker.check_model(model)
onnx.save(model, "vendor/arabic-ocr/khatt-v2.onnx")
Path("client/src/lib/paper-handwriting-characters.json").write_text(json.dumps(data["vocab"], ensure_ascii=False) + "\n")
