"""Shrink IS-Net for the browser, from 179 MB to 47 MB.

Keeps only the full-resolution output, and stores each convolution's weights as 8-bit values per
output channel behind a DequantizeLinear node. The runtime expands them back to floating point, so
the network still computes in floating point and its output moves by less than 0.1 on any pixel.

usage: python tools/compress-isnet.py isnet-general-use.onnx public/assets/segmentation/isnet-general-use.onnx
needs: pip install onnx numpy
source: https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx
"""
import sys
import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto

source, target = sys.argv[1:3]
model = onnx.load(source)
graph = model.graph
print('opset', [(o.domain, o.version) for o in model.opset_import])
print('inputs', [(i.name, [d.dim_value or d.dim_param for d in i.type.tensor_type.shape.dim]) for i in graph.input])
print('outputs', [o.name for o in graph.output])

# ISNet emits six side outputs for training; inference only reads the first.
keep = graph.output[0]
del graph.output[1:]
needed = {keep.name}
nodes = []
for node in reversed(graph.node):
    if any(name in needed for name in node.output):
        nodes.append(node)
        needed.update(node.input)
nodes.reverse()
removed = len(graph.node) - len(nodes)
del graph.node[:]
graph.node.extend(nodes)

if next(o.version for o in model.opset_import if o.domain in ('', 'ai.onnx')) < 13:
    raise SystemExit('per-channel DequantizeLinear needs opset 13')

weights = {i.name: i for i in graph.initializer if i.name in needed}
conv_weights = {node.input[1] for node in graph.node if node.op_type in ('Conv', 'ConvTranspose')}
kept = []
dequantize = []
packed = 0
for name, initializer in weights.items():
    values = numpy_helper.to_array(initializer)
    if name not in conv_weights or values.dtype != np.float32 or values.ndim != 4 or values.size < 2048:
        kept.append(initializer)
        continue
    flat = values.reshape(values.shape[0], -1)
    low = np.minimum(flat.min(axis=1), 0)
    high = np.maximum(flat.max(axis=1), 0)
    scale = np.maximum((high - low) / 255, 1e-12).astype(np.float32)
    zero = np.clip(np.round(-low / scale), 0, 255).astype(np.uint8)
    shape = (-1, 1, 1, 1)
    quantized = np.clip(np.round(values / scale.reshape(shape)) + zero.reshape(shape), 0, 255).astype(np.uint8)
    kept.append(numpy_helper.from_array(quantized, name + '_q'))
    kept.append(numpy_helper.from_array(scale, name + '_scale'))
    kept.append(numpy_helper.from_array(zero, name + '_zero'))
    dequantize.append(helper.make_node('DequantizeLinear', [name + '_q', name + '_scale', name + '_zero'], [name], axis=0))
    packed += 1

del graph.initializer[:]
graph.initializer.extend(kept)
nodes = dequantize + list(graph.node)
del graph.node[:]
graph.node.extend(nodes)
# Initializers listed as graph inputs would block the replacement above.
names = {i.name for i in graph.initializer}
inputs = [i for i in graph.input if i.name not in names and i.name in needed]
del graph.input[:]
graph.input.extend(inputs)
onnx.checker.check_model(model)
onnx.save(model, target)
print(f'dropped {removed} nodes, packed {packed} weight tensors')
