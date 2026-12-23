// Joins the house, its light map layout and meshopt compression into one GLB.
// Usage: node pack.js <work folder> <out.glb>
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
const [, , W, OUT] = process.argv;
const meta = JSON.parse(readFileSync(`${W}/mesh.json`)), raw = readFileSync(`${W}/mesh.bin`), ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene();
for (const e of meta) {
  const prim = doc.createPrimitive(), attr = (name, type, k) => { if (e[k] == null) return; prim.setAttribute(name, doc.createAccessor().setType(type).setArray(new Float32Array(ab, e[k], e.n * (type === 'VEC3' ? 3 : 2))).setBuffer(buf)); };
  attr('POSITION', 'VEC3', 'p'); attr('NORMAL', 'VEC3', 'nn'); attr('TEXCOORD_0', 'VEC2', 'u'); attr('TEXCOORD_1', 'VEC2', 'l');
  scene.addChild(doc.createNode(`${e.g}-${e.mat}`).setMesh(doc.createMesh(`${e.g}-${e.mat}`).addPrimitive(prim)));
}
await MeshoptEncoder.ready;
await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(OUT, doc);
