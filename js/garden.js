// Leaves of the garden trees and shrubs. Trunks, stones and paving are part of villa.glb.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';
import { rand, span, leaves } from './textures.js';

function foliage(B, mat, x, y, z, rx, ry, count, size) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const n = new THREE.Vector3(span(-1, 1), span(-1, 1), span(-1, 1)).normalize();
    const g = new THREE.PlaneGeometry(size, size); g.rotateX(span(-.9, .9)); g.rotateY(span(0, 6.3));
    const r = span(.72, 1), px = x + n.x * rx * r, py = y + n.y * ry * r, pz = z + n.z * rx * r;
    g.translate(px, py, pz);
    const na = g.attributes.normal, nn = n.clone().setY(n.y + .35).normalize();
    for (let k = 0; k < na.count; k++) na.setXYZ(k, nn.x, nn.y, nn.z);
    list.push(g.toNonIndexed());
  }
  return B.add(mat, mergeGeometries(list));
}
function tree(B, x, z, h, mat) {
  for (let i = 0; i < 9; i++) foliage(B, i % 3 ? mat : 'leaf', x + span(-1, 1) * h * .2, h * span(.45, .9), z + span(-1, 1) * h * .2, h * .19, h * .15, 62, h * .1);
}
function shrub(B, x, z, r, mat = 'leaf', y = 0) {
  B.add('leafDark', new THREE.IcosahedronGeometry(r * .72, 2).translate(x, y + r * .7, z));
  foliage(B, mat, x, y + r * .75, z, r * .85, r * .72, 130, r * .5);
}

export function createGarden() {
  const bins = {}, B = { add(mat, geo) { if (geo.index) geo = geo.toNonIndexed(); (bins[mat] ??= []).push(geo); return B; } }, group = new THREE.Group(), map = leaves();
  void rand;
  for (let x = .6; x < 4.4; x += .42) { shrub(B, x, 13.1, .3, 'leafDark', .36); }
  shrub(B, 4.3, 13.15, .3, 'leafWine', .4);
  for (const [x, z, r, m] of [[-.6, 14.6, .62, 'leaf'], [.9, 14.9, .55, 'leaf'], [2.2, 14.7, .48, 'leafDark'], [3.2, 14.9, .42, 'leaf'], [9.5, 14.2, .6, 'leafDark'], [10.7, 14.6, .55, 'leaf'], [11.7, 14.1, .5, 'leafDark'], [12.5, 14.8, .66, 'leaf'], [13.8, 14.1, .55, 'leaf'], [15, 14.7, .7, 'leafDark'], [-1.9, 14.1, .7, 'leafDark'], [10, 13.1, .34, 'leafDark'], [10.8, 13.2, .3, 'leaf'], [12.6, 13.4, .36, 'leaf'], [-3.4, 13.4, .8, 'leaf'], [16.6, 13.6, .9, 'leaf']]) shrub(B, x, z, r, m);
  for (const [x, z, h, m] of [[-5.4, 6.2, 5.6, 'leafDark'], [-5, -.5, 7, 'leaf'], [-4.6, -4.4, 6, 'leafDark'], [17.6, 8.6, 5.6, 'leafDark'], [18, 1.5, 7, 'leaf'], [17.5, -4.6, 6, 'leafDark'], [2.5, -5, 6.2, 'leaf'], [9.8, -5.2, 6.8, 'leafDark'], [-5.4, 17.5, 5, 'leaf'], [18.8, 17.8, 5.2, 'leaf']]) tree(B, x, z, h, m);
  for (let i = 0; i < 15; i++) { const a = i / 15 * 6.28, r = span(33, 46), x = 6.5 + Math.sin(a) * r, z = 6 + Math.cos(a) * r; if (z < 16) tree(B, x, z, span(7, 11), i % 2 ? 'leafDark' : 'leaf'); }
  for (const [mat, color] of [['leaf', '#86ad5c'], ['leafDark', '#5c8547'], ['leafWine', '#97375a']]) {
    const m = new THREE.Mesh(mergeGeometries(bins[mat]), new THREE.MeshStandardMaterial({ color, map, alphaTest: .45, side: THREE.DoubleSide, roughness: .8, envMapIntensity: .35 }));
    m.castShadow = m.receiveShadow = true; m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .45 }); group.add(m);
  }
  return group;
}
