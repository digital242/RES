// The walk engine: draws the villa on the ordinary processor, so it runs in every browser without a graphics card.
// 1. raster: finds, for every point on screen, the nearest triangle (groups hidden behind walls are skipped)
// 2. shade: colours each point once: surface picture x tint x baked light, then the film response
// relight() mixes sky, lamps and direct sun into the light maps whenever the time of day changes.
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef signed char i8; typedef float f32;
#define API(n) __attribute__((export_name(#n)))
#define sqrtf __builtin_sqrtf
#define floorf __builtin_floorf
#define ceilf __builtin_ceilf
#define fabsf __builtin_fabsf
#define fminf __builtin_wasm_min_f32
#define fmaxf __builtin_wasm_max_f32
void *memset(void *d, int c, unsigned long n) { u8 *p = d; while (n--) *p++ = c; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { u8 *p = d; const u8 *q = s; while (n--) *p++ = *q++; return d; }

typedef struct { u16 x, y, z; i8 n0, n1; f32 u, v; u16 lu, lv; } Vert;                      // 20 bytes
typedef struct { u32 v, t; u8 vc, tc, mat, door, atlas, two, r0, r1; f32 c[3], rad, ax[3], cut; } Group; // 48 bytes
typedef struct { f32 tint[4], light[4]; int tex, leaf, glass, sky; } Mat;                      // 48 bytes; light: for surfaces without a light map
typedef struct { u32 *mip[11]; int log2, levels; } Tex;                                          // 52 bytes
typedef struct { f32 x, y, z; } V3;

extern u8 __heap_base; static u32 top = 0;
API(alloc) void *alloc(u32 n) { if (!top) top = (u32)&__heap_base; top = (top + 15) & ~15u; u32 p = top; top += n + 64; u32 need = (top + 65535) >> 16, have = __builtin_wasm_memory_size(0); if (need > have && __builtin_wasm_memory_grow(0, need - have) == (unsigned long)-1) return 0; return (void *)p; }

#define MAXG 8192
static Vert *V; static u8 *T; static Group *G; static int nG; static Mat mats[64]; static Tex texs[16];
static u16 *LM[3]; static int LS[3]; static u8 *raw[3], *sunv[3];                                // light maps: mixed, and raw sky rgb + lamp
static u32 *bg; static u16 *tone; static f32 *zb; static u32 *ib, *out; static f32 *hz; static u8 seen[MAXG]; static f32 doorA[3], hingeX[3] = {0, 5.62f, 7.58f}, hingeZ = 10.84f;
static f32 dc[3] = {1, 1, 1}, ds[3];
#define LO -20.f
#define LOY -2.f
#define ST (80.f / 65535.f)
#define TN 33
#define TMAX 1.6f
#define LRANGE 6.f

API(setup) void setup(Vert *v, u8 *t, Group *g, int n, u32 *sky, u16 *tn, f32 *z, u32 *id, u32 *o, f32 *h) { if (n > MAXG) __builtin_trap(); V = v; T = t; G = g; nG = n; bg = sky; tone = tn; zb = z; ib = id; out = o; hz = h; }
API(material) Mat *material(int i) { return &mats[i]; }
API(texture) Tex *texture(int i, u32 *data, int l2) {
  Tex *x = &texs[i]; x->log2 = l2; x->mip[0] = data; int l = 0; u8 *s = (u8 *)data;
  for (int n = 1 << l2; n > 1; n >>= 1) { int h = n >> 1; u8 *d = alloc(h * h * 4); x->mip[++l] = (u32 *)d; for (int y = 0; y < h; y++) for (int q = 0; q < h; q++) for (int c = 0; c < 4; c++) d[(y * h + q) * 4 + c] = (s[(y * 2 * n + q * 2) * 4 + c] + s[(y * 2 * n + q * 2 + 1) * 4 + c] + s[((y * 2 + 1) * n + q * 2) * 4 + c] + s[((y * 2 + 1) * n + q * 2 + 1) * 4 + c] + 2) >> 2; s = d; }
  x->levels = l; return x;
}
API(lightmap) void lightmap(int i, u8 *r, int size) { raw[i] = r; LS[i] = size; LM[i] = alloc(size * size * 8); sunv[i] = alloc(size * size); }

static f32 sine(f32 x) { f32 y = x * x; return x * (1 - y / 6 * (1 - y / 20 * (1 - y / 42))); }
API(doors) void doors(f32 a) { doorA[1] = a; doorA[2] = -a; for (int i = 1; i < 3; i++) { ds[i] = sine(doorA[i]); dc[i] = sqrtf(1 - ds[i] * ds[i]); } }
static inline V3 pos(const Vert *v, int d) {
  V3 p = {LO + v->x * ST, LOY + v->y * ST, LO + v->z * ST};
  if (d) { f32 x = p.x * dc[d] + p.z * ds[d], z = -p.x * ds[d] + p.z * dc[d]; p.x = x + hingeX[d]; p.y += .45f; p.z = z + hingeZ; }
  return p;
}
static inline V3 centre(const Group *g) { V3 p = {g->c[0], g->c[1], g->c[2]}; int d = g->door; if (d) { f32 x = p.x * dc[d] + p.z * ds[d], z = -p.x * ds[d] + p.z * dc[d]; p.x = x + hingeX[d]; p.y += .45f; p.z = z + hingeZ; } return p; }

/* ---------- camera ---------- */
static f32 cp[3], R[9], F, cx, cy; static int W, H, Y0, Y1, S; // R rows: right, up, forward
static inline V3 view(V3 p) { f32 x = p.x - cp[0], y = p.y - cp[1], z = p.z - cp[2]; return (V3){R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z}; }
API(camera) void camera(f32 x, f32 y, f32 z, f32 sy, f32 cyw, f32 sp, f32 cpt, f32 f, int w, int h, f32 jx, f32 jy) {
  cp[0] = x; cp[1] = y; cp[2] = z; F = f; W = w; H = h; S = (w + 11) & ~7; cx = w * .5f + jx; cy = h * .5f + jy;
  R[0] = cyw; R[1] = 0; R[2] = -sy; R[3] = sy * sp; R[4] = cpt; R[5] = cyw * sp; R[6] = -sy * cpt; R[7] = sp; R[8] = -cyw * cpt; // yaw left, pitch up
}

/* ---------- raster ---------- */
typedef struct { f32 x, y, iz; } SV;
#define NEAR .06f
static int flip; static f32 mp4[4]; static const Tex *aT; static f32 aU[9]; static int blend; static v128_t blendA, blendC;
static inline f32 edgeX(const SV *a, const SV *b, f32 y) { if (a->y > b->y) { const SV *t = a; a = b; b = t; } return a->x + (y - a->y) * ((b->x - a->x) / (b->y - a->y)); }
static inline void tri(const SV *a, const SV *b, const SV *c, u32 id, int two, int alpha) {
  f32 ar = (b->x - a->x) * (c->y - a->y) - (c->x - a->x) * (b->y - a->y);
  if (flip) { const SV *t = b; b = c; c = t; ar = -ar; } if (ar >= 0) { if (!two || ar == 0) return; const SV *t = b; b = c; c = t; ar = -ar; }
  f32 mn = fminf(a->y, fminf(b->y, c->y)), mx = fmaxf(a->y, fmaxf(b->y, c->y)); if (mx <= Y0 || mn >= Y1) return;
  int y0 = (int)ceilf(fmaxf(mn, (f32)Y0) - .5f), y1 = (int)ceilf(fminf(mx, (f32)Y1) - .5f); if (y0 >= y1) return;
  f32 lx = fminf(a->x, fminf(b->x, c->x)), hx = fmaxf(a->x, fmaxf(b->x, c->x)); if (hx <= .5f || lx >= W) return; if (ceilf(lx - .5f) >= ceilf(hx - .5f)) return;
  const SV *p[3] = {a, b, c}; if (p[0]->y > p[1]->y) { const SV *t = p[0]; p[0] = p[1]; p[1] = t; } if (p[1]->y > p[2]->y) { const SV *t = p[1]; p[1] = p[2]; p[2] = t; } if (p[0]->y > p[1]->y) { const SV *t = p[0]; p[0] = p[1]; p[1] = t; }
  f32 dl = p[2]->y - p[0]->y, sL = (p[2]->x - p[0]->x) / dl, dA = p[1]->y - p[0]->y, dB = p[2]->y - p[1]->y, sA = dA > 0 ? (p[1]->x - p[0]->x) / dA : 0, sB = dB > 0 ? (p[2]->x - p[1]->x) / dB : 0;
  int right = p[1]->x > p[0]->x + dA * sL; // the middle corner lies on the right
  f32 inv = 1 / ar, u1 = b->iz - a->iz, u2 = c->iz - a->iz, zx = (u1 * (c->y - a->y) - u2 * (b->y - a->y)) * inv, zy = (u2 * (b->x - a->x) - u1 * (c->x - a->x)) * inv;
  f32 zmax = fmaxf(a->iz, fmaxf(b->iz, c->iz)) * 1.0001f; v128_t ZM = wasm_f32x4_splat(zmax), I = wasm_i32x4_splat(id), step = wasm_f32x4_splat(zx * 4);
  for (int y = y0; y < y1; y++) {
    f32 yc = y + .5f, e = p[0]->x + (yc - p[0]->y) * sL, o = yc < p[1]->y ? p[0]->x + (yc - p[0]->y) * sA : p[1]->x + (yc - p[1]->y) * sB, l = right ? e : o, r = right ? o : e;
    int x0 = (int)ceilf(fmaxf(l, 0) - .5f), x1 = (int)ceilf(fminf(r, (f32)W) - .5f); if (x0 >= x1) continue; if (x0 < 0) x0 = 0;
    f32 z0 = a->iz + (yc - a->y) * zy + (x0 + .5f - a->x) * zx; f32 *zp = zb + y * S + x0; u32 *ip = ib + y * S + x0; int n = x1 - x0;
    if (alpha) {
      f32 ry = (cy - yc) / F;
      for (int i = 0; i < n; i++) { f32 z = fminf(z0 + i * zx, zmax); if (z <= zp[i]) continue; f32 rx = (x0 + i + .5f - cx) / F, q = 1 / (aU[6] * rx + aU[7] * ry + aU[8]), u = (aU[0] * rx + aU[1] * ry + aU[2]) * q, v = (aU[3] * rx + aU[4] * ry + aU[5]) * q; int m = (1 << aT->log2) - 1, tx = (int)(u * (m + 1)) & m, ty = (int)(v * (m + 1)) & m; if ((aT->mip[0][ty * (m + 1) + tx] >> 24) < 115) continue; zp[i] = z; ip[i] = id; }
      continue;
    }
    v128_t Z = wasm_f32x4_add(wasm_f32x4_splat(z0), wasm_f32x4_mul(wasm_f32x4_splat(zx), wasm_f32x4_const(0, 1, 2, 3)));
    for (int i = 0; i < n; i += 4) {
      v128_t z = wasm_f32x4_pmin(ZM, Z), old = wasm_v128_load(zp + i), m = wasm_f32x4_gt(z, old); Z = wasm_f32x4_add(Z, step);
      if (n - i < 4) m = wasm_v128_and(m, wasm_i32x4_lt(wasm_i32x4_const(0, 1, 2, 3), wasm_i32x4_splat(n - i)));
      if (!wasm_v128_any_true(m)) continue;
      if (blend) { u32 *op = out + y * S + x0 + i; v128_t c = wasm_v128_load(op), lo = wasm_u16x8_extend_low_u8x16(c), hi = wasm_u16x8_extend_high_u8x16(c); lo = wasm_i16x8_add(lo, wasm_i16x8_shr(wasm_i16x8_mul(wasm_i16x8_sub(blendC, lo), blendA), 7)); hi = wasm_i16x8_add(hi, wasm_i16x8_shr(wasm_i16x8_mul(wasm_i16x8_sub(blendC, hi), blendA), 7)); wasm_v128_store(op, wasm_v128_bitselect(wasm_u8x16_narrow_i16x8(lo, hi), c, m)); continue; }
      wasm_v128_store(zp + i, wasm_v128_bitselect(z, old, m)); wasm_v128_store(ip + i, wasm_v128_bitselect(I, wasm_v128_load(ip + i), m));
    }
  }
}
static inline SV proj(V3 p) { f32 iz = 1 / p.z; return (SV){cx + F * p.x * iz, cy - F * p.y * iz, iz}; }
static inline V3 cross(V3 a, V3 b) { return (V3){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline V3 sub(V3 a, V3 b) { return (V3){a.x - b.x, a.y - b.y, a.z - b.z}; }
// u and v over the ray (x, y, 1): (E . ray) / (n . ray)
static inline void plane(const V3 *P, f32 a0, f32 a1, f32 a2, V3 n, V3 n1, V3 n2, f32 *o) { f32 p = a1 - a0, q = a2 - a0; o[0] = n.x * a0 + n1.x * p + n2.x * q; o[1] = n.y * a0 + n1.y * p + n2.y * q; o[2] = n.z * a0 + n1.z * p + n2.z * q; }
static u32 drawn;
static void group(int gi) {
  const Group *g = &G[gi]; V3 c[64]; SV s[64]; int near = 0; const Vert *v = V + g->v; const u8 *t = T + g->t * 3; int leaf = mats[g->mat].leaf;
  u8 behind[64]; for (int i = 0; i < g->vc; i++) { V3 w = pos(v + i, g->door); behind[i] = flip && mp4[0] * w.x + mp4[1] * w.y + mp4[2] * w.z - mp4[3] < .02f; c[i] = view(w); if (c[i].z < NEAR) near = 1; else s[i] = proj(c[i]); }
  drawn += g->tc; if (leaf) aT = &texs[mats[g->mat].tex];
  for (int i = 0; i < g->tc; i++, t += 3) {
    u32 id = ((u32)(gi + 1) << 7) | i; int a = t[0], b = t[1], d = t[2]; if (flip && behind[a] && behind[b] && behind[d]) continue;
    if (leaf) { V3 P[3] = {c[a], c[b], c[d]}, e1 = sub(P[1], P[0]), e2 = sub(P[2], P[0]), n = cross(e1, e2), n1 = cross(e2, P[0]), n2 = cross(P[0], e1); aU[6] = n.x; aU[7] = n.y; aU[8] = n.z; plane(P, v[a].u, v[b].u, v[d].u, n, n1, n2, aU); plane(P, v[a].v, v[b].v, v[d].v, n, n1, n2, aU + 3); }
    if (!near) { tri(&s[a], &s[b], &s[d], id, g->two, leaf); continue; }
    V3 q[3] = {c[a], c[b], c[d]}; SV o[4]; int k = 0;
    for (int j = 0; j < 3; j++) { V3 A = q[j], B = q[(j + 1) % 3]; if (A.z >= NEAR) o[k++] = proj(A); if ((A.z >= NEAR) != (B.z >= NEAR)) { f32 m = (NEAR - A.z) / (B.z - A.z); o[k++] = proj((V3){A.x + (B.x - A.x) * m, A.y + (B.y - A.y) * m, NEAR}); } }
    if (k > 2) tri(&o[0], &o[1], &o[2], id, g->two, leaf); if (k > 3) tri(&o[0], &o[2], &o[3], id, g->two, leaf);
  }
}
static u16 order[MAXG], sorted[MAXG]; static f32 dist[MAXG]; static V3 cen[MAXG];
static int collect(void) {
  f32 hw = fmaxf(cx, W - cx), li = 1 / sqrtf(F * F + hw * hw), a = cy - Y0, b = Y1 - cy, la = 1 / sqrtf(F * F + a * a), lb = 1 / sqrtf(F * F + b * b); int n = 0;
  static u32 cnt[257]; for (int i = 0; i < 257; i++) cnt[i] = 0;
  for (int i = 0; i < nG; i++) {
    const Group *g = &G[i]; if (mats[g->mat].glass == 1) continue; V3 w = centre(g), p = view(w); f32 r = g->rad; if (flip && (mp4[0] * w.x + mp4[1] * w.y + mp4[2] * w.z - mp4[3] < .02f - r || mats[g->mat].glass)) continue;
    if (p.z < NEAR - r || (p.z * hw - fabsf(p.x) * F) * li < -r || (p.z * a - p.y * F) * la < -r || (p.z * b + p.y * F) * lb < -r) continue;
    if (g->cut < 1 && !g->door) { f32 x = w.x - cp[0], y = w.y - cp[1], z = w.z - cp[2]; if (x * g->ax[0] + y * g->ax[1] + z * g->ax[2] >= g->cut * sqrtf(x * x + y * y + z * z) + r) continue; }
    cen[i] = p; f32 d = fmaxf(0, p.z - r); dist[i] = d; int k = (int)fminf(255, d * 8); cnt[k + 1]++; order[n++] = i;
  }
  for (int i = 1; i < 257; i++) cnt[i] += cnt[i - 1]; for (int i = 0; i < n; i++) { int g = order[i], k = (int)fminf(255, dist[g] * 8); sorted[cnt[k]++] = g; } return n;
}
static int HW;
static void pyramid(void) { HW = (W + 7) >> 3; for (int y = Y0 >> 3; y < (Y1 + 7) >> 3; y++) for (int x = 0; x < HW; x++) { v128_t m = wasm_f32x4_splat(1e9f); int ye = y * 8 + 8 < Y1 ? y * 8 + 8 : Y1; for (int j = y * 8 < Y0 ? Y0 : y * 8; j < ye; j++) { const f32 *p = zb + j * S + x * 8; m = wasm_f32x4_pmin(m, wasm_v128_load(p)); if (x * 8 + 4 < W) m = wasm_f32x4_pmin(m, wasm_v128_load(p + 4)); } hz[y * HW + x] = fminf(fminf(wasm_f32x4_extract_lane(m, 0), wasm_f32x4_extract_lane(m, 1)), fminf(wasm_f32x4_extract_lane(m, 2), wasm_f32x4_extract_lane(m, 3))); } }
static int hidden(int i) {
  V3 p = cen[i]; f32 r = G[i].rad, zn = p.z - r; if (zn < .15f) return 0; f32 iz = 1 / zn, k = F * iz;
  f32 ax = p.x - r, bx = p.x + r, ay = p.y - r, by = p.y + r, zf = F / (p.z + r);
  int x0 = (int)floorf(cx + (ax < 0 ? ax * k : ax * zf)) >> 3, x1 = (int)(cx + (bx > 0 ? bx * k : bx * zf)) >> 3, y0 = (int)floorf(cy - (by > 0 ? by * k : by * zf)) >> 3, y1 = (int)(cy - (ay < 0 ? ay * k : ay * zf)) >> 3;
  if (x0 < 0) x0 = 0; if (x1 >= HW) x1 = HW - 1; if (y0 < Y0 >> 3) y0 = Y0 >> 3; if (y1 > (Y1 - 1) >> 3) y1 = (Y1 - 1) >> 3;
  for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (hz[y * HW + x] < iz) return 0; return 1;
}
API(raster) u32 raster(int y0, int y1) {
  Y0 = y0; Y1 = y1; drawn = 0; blend = 0; v128_t zero = wasm_i32x4_splat(0); for (int i = y0 * S; i < y1 * S; i += 4) { wasm_v128_store(zb + i, zero); wasm_v128_store(ib + i, zero); }
  int n = collect(); for (int i = 0; i < n; i++) if (seen[sorted[i]]) group(sorted[i]);
  pyramid(); for (int i = 0; i < n; i++) if (!seen[sorted[i]] && !hidden(sorted[i])) group(sorted[i]);
  return drawn;
}
API(forget) void forget(void) { for (int i = 0; i < nG; i++) seen[i] = 0; }
API(fade) void fade(void) { for (int i = 0; i < nG; i++) if (seen[i]) seen[i]--; }

/* ---------- shade ---------- */
typedef struct { u32 id; f32 n[3], u[3], v[3], a[3], b[3]; } Setup; static Setup cache[2048];
static const Setup *setupTri(u32 id) {
  Setup *s = &cache[(id ^ (id >> 9)) & 2047]; if (s->id == id) return s; s->id = id;
  const Group *g = &G[(id >> 7) - 1]; const u8 *t = T + (g->t + (id & 127)) * 3; const Vert *v = V + g->v, *A = v + t[0], *B = v + t[1], *C = v + t[2];
  V3 P[3] = {view(pos(A, g->door)), view(pos(B, g->door)), view(pos(C, g->door))}, e1 = sub(P[1], P[0]), e2 = sub(P[2], P[0]), n = cross(e1, e2), n1 = cross(e2, P[0]), n2 = cross(P[0], e1);
  s->n[0] = n.x; s->n[1] = n.y; s->n[2] = n.z; plane(P, A->u, B->u, C->u, n, n1, n2, s->u); plane(P, A->v, B->v, C->v, n, n1, n2, s->v);
  if (g->atlas < 3) { f32 k = LS[g->atlas] / 65535.f; plane(P, A->lu * k - .5f, B->lu * k - .5f, C->lu * k - .5f, n, n1, n2, s->a); plane(P, A->lv * k - .5f, B->lv * k - .5f, C->lv * k - .5f, n, n1, n2, s->b); }
  return s;
}
static inline v128_t px8(u32 c) { return wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(wasm_u16x8_extend_low_u8x16(wasm_i32x4_make(c, 0, 0, 0)))); }
static inline v128_t bil8(u32 a, u32 b, u32 c, u32 d, f32 fx, f32 fy) { // weights in 7 bits
  int x = (int)(fx * 128), y = (int)(fy * 128); v128_t ac = wasm_u16x8_extend_low_u8x16(wasm_i32x4_make(a, c, 0, 0)), bd = wasm_u16x8_extend_low_u8x16(wasm_i32x4_make(b, d, 0, 0));
  v128_t h = wasm_i16x8_add(wasm_i16x8_mul(ac, wasm_i16x8_splat(128 - x)), wasm_i16x8_mul(bd, wasm_i16x8_splat(x)));
  v128_t lo = wasm_u32x4_extend_low_u16x8(h), hi = wasm_u32x4_extend_high_u16x8(h); return wasm_f32x4_convert_i32x4(wasm_i32x4_add(wasm_i32x4_mul(lo, wasm_i32x4_splat(128 - y)), wasm_i32x4_mul(hi, wasm_i32x4_splat(y)))); // x 16384
}
#define MIX(a, b) wasm_i16x8_shuffle(a, b, 0, 8, 1, 9, 2, 10, 3, 11) // pairs up the channels of two points
#define PAIR(l, r) wasm_i32x4_splat((int)(((u32)(r) << 16) | (u32)(l)))
#define L64(p) wasm_v128_load64_zero(p)
static inline u32 film(v128_t c) { // c: linear light; the film response is a small table in three dimensions, 15-bit entries
  v128_t q = wasm_f32x4_mul(wasm_f32x4_sqrt(wasm_f32x4_sqrt(c)), wasm_f32x4_splat((TN - 1) / TMAX * 256)); q = wasm_f32x4_pmin(wasm_f32x4_splat((TN - 1) * 256 - 1), q);
  q = wasm_f32x4_add(q, wasm_f32x4_splat(12582912.f)); // the lower bits now hold the number, 8 of them the fraction
  int R8 = wasm_i32x4_extract_lane(q, 0) & 0x3fff, G8 = wasm_i32x4_extract_lane(q, 1) & 0x3fff, B8 = wasm_i32x4_extract_lane(q, 2) & 0x3fff, r = R8 & 255, g = G8 & 255, b = B8 & 255;
  const u16 *p = tone + ((B8 >> 8) * TN * TN + (G8 >> 8) * TN + (R8 >> 8)) * 4; int a1, a2, w1, w2, w3; enum { X = 4, Yy = TN * 4, Z = TN * TN * 4 }; // tetrahedra: only four entries
  if (r >= g) { if (g >= b) { a1 = X; a2 = X + Yy; w1 = r; w2 = g; w3 = b; } else if (r >= b) { a1 = X; a2 = X + Z; w1 = r; w2 = b; w3 = g; } else { a1 = Z; a2 = X + Z; w1 = b; w2 = r; w3 = g; } }
  else { if (r >= b) { a1 = Yy; a2 = X + Yy; w1 = g; w2 = r; w3 = b; } else if (g >= b) { a1 = Yy; a2 = Yy + Z; w1 = g; w2 = b; w3 = r; } else { a1 = Z; a2 = Yy + Z; w1 = b; w2 = g; w3 = r; } }
  v128_t v = wasm_i32x4_add(wasm_i32x4_dot_i16x8(MIX(L64(p), L64(p + a1)), PAIR(256 - w1, w1 - w2)), wasm_i32x4_dot_i16x8(MIX(L64(p + a2), L64(p + X + Yy + Z)), PAIR(w2 - w3, w3)));
  v = wasm_u32x4_shr(v, 15); v = wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(v, v), v); return wasm_i32x4_extract_lane(v, 0) | 0xff000000u;
}
#define BN 512
static inline u32 sky(f32 dx, f32 dy, f32 dz) {
  f32 ax = fabsf(dx), ay = fabsf(dy), az = fabsf(dz), u, v; int f;
  if (dy > ax && dy > az) { f = 4; u = dx / ay; v = -dz / ay; } else if (az >= ax) { f = dz < 0 ? 0 : 2; u = (dz < 0 ? dx : -dx) / az; v = -dy / az; } else { f = dx > 0 ? 1 : 3; u = (dx > 0 ? dz : -dz) / ax; v = -dy / ax; }
  u *= 256 / 264.f; v *= 256 / 264.f; // the pictures reach a little past the corner
  f32 x = fminf(fmaxf((u + 1) * (BN / 2) - .5f, 2), BN - 3.01f), y = fminf(fmaxf((v + 1) * (BN / 2) - .5f, 2), BN - 3.01f); int xi = (int)x, yi = (int)y; const u32 *p = bg + yi * BN * 5 + f * BN + xi;
  v128_t c = wasm_f32x4_mul(bil8(p[0], p[1], p[BN * 5], p[BN * 5 + 1], x - xi, y - yi), wasm_f32x4_splat(1 / 16384.f)); v128_t o = wasm_i32x4_trunc_sat_f32x4(c); o = wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(o, o), o); return wasm_i32x4_extract_lane(o, 0) | 0xff000000u;
}
#define SKIP 0xffffffffu
static int mg, m0, m1; static V3 normal(const Vert *v); // mirror seen in this picture, and its rows
API(shade) void shade(int y0, int y1) {
  f32 k = 1 / F;
  for (int i = 0; i < 2048; i++) cache[i].id = 0; if (!flip) mg = -1;
  for (int y = y0; y < y1; y++) {
    const u32 *ip = ib + y * S; u32 *op = out + y * S; f32 ry = (cy - y - .5f) * k;
    for (int x = 0; x < W;) {
      u32 id = ip[x]; int e = x + 1; while (e < W && ip[e] == id) e++;
      if (id == SKIP) { x = e; continue; }
      if (!id) { for (; x < e; x++) { f32 rx = (x + .5f - cx) * k; op[x] = sky(R[0] * rx + R[3] * ry + R[6], R[1] * rx + R[4] * ry + R[7], R[2] * rx + R[5] * ry + R[8]); } continue; }
      const Setup *s = setupTri(id); const Group *g = &G[(id >> 7) - 1]; seen[(id >> 7) - 1] = 3; const Mat *m = &mats[g->mat]; if (m->glass == 2 && !flip) { if (mg < 0) { mg = (id >> 7) - 1; m0 = y; } m1 = y + 1; }
      f32 bn = s->n[1] * ry + s->n[2], bu = s->u[1] * ry + s->u[2], bv = s->v[1] * ry + s->v[2], ba = s->a[1] * ry + s->a[2], bb = s->b[1] * ry + s->b[2];
      v128_t tint = wasm_v128_load(m->tint), flat = wasm_v128_load(m->light), shine = wasm_f32x4_splat(m->tint[3]); flat = wasm_f32x4_mul(flat, flat); const Tex *tx = m->tex >= 0 ? &texs[m->tex] : 0; const u16 *lm = g->atlas < 3 ? LM[g->atlas] : 0; int ls = lm ? LS[g->atlas] : 0; f32 lmx = ls - 1.01f;
      while (x < e) {
        int stop = x + 16 < e ? x + 16 : e; const u32 *mp = 0; int l2 = 0, mask = 0; f32 ts = 0;
        if (tx) { // how coarse a copy of the surface picture is needed here
          f32 rx = ((x + stop) * .5f - cx) * k, q = 1 / (s->n[0] * rx + bn), u = (s->u[0] * rx + bu) * q, v = (s->v[0] * rx + bv) * q, a = (s->u[0] - u * s->n[0]) * q, b = (s->v[0] - v * s->n[0]) * q, c = (s->u[1] - u * s->n[1]) * q, d = (s->v[1] - v * s->n[1]) * q;
          f32 z = k * (1 << tx->log2), r2 = sqrtf((a * a + b * b) * (c * c + d * d)) * z * z; int l = 0; while (r2 > 2.4f && l < tx->levels) { r2 *= .25f; l++; } l2 = tx->log2 - l; mask = (1 << l2) - 1; ts = (f32)(1 << l2); mp = tx->mip[l];
        }
        // exact at both ends of the stretch, straight in between
        f32 r0 = (x + .5f - cx) * k, r1 = (stop - .5f - cx) * k, q0 = 1 / (s->n[0] * r0 + bn), q1 = 1 / (s->n[0] * r1 + bn), part = stop - x > 1 ? 65536.f / (stop - x - 1) : 0; int U = 0, Vv = 0, La = 0, Lb = 0, dU = 0, dV = 0, dA_ = 0, dB_ = 0;
        if (mp) { f32 a = (s->u[0] * r0 + bu) * q0 * ts - .5f, b = (s->v[0] * r0 + bv) * q0 * ts - .5f, c = (s->u[0] * r1 + bu) * q1 * ts - .5f, d = (s->v[0] * r1 + bv) * q1 * ts - .5f, fa = floorf(a), fb = floorf(b); U = ((int)fa & mask) * 65536 + (int)((a - fa) * 65536); Vv = ((int)fb & mask) * 65536 + (int)((b - fb) * 65536); dU = (int)((c - a) * part); dV = (int)((d - b) * part); }
        if (lm) { f32 a = fminf(fmaxf((s->a[0] * r0 + ba) * q0, 0), lmx), b = fminf(fmaxf((s->b[0] * r0 + bb) * q0, 0), lmx), c = fminf(fmaxf((s->a[0] * r1 + ba) * q1, 0), lmx), d = fminf(fmaxf((s->b[0] * r1 + bb) * q1, 0), lmx); La = (int)(a * 65536); Lb = (int)(b * 65536); dA_ = (int)((c - a) * part); dB_ = (int)((d - b) * part); }
        const v128_t z = wasm_i32x4_splat(0);
        for (; x < stop; x++) {
          v128_t c = tint;
          if (mp) { int i = (U >> 16) & mask, j = ((Vv >> 16) & mask) << l2, i1 = (i + 1) & mask, j1 = (j + (1 << l2)) & ((1 << (2 * l2)) - 1), fu = (U >> 9) & 127, fv = (Vv >> 9) & 127; U += dU; Vv += dV;
            v128_t t0 = wasm_i8x16_shuffle(wasm_i32x4_make(mp[j + i], mp[j + i1], mp[j1 + i], mp[j1 + i1]), z, 0, 4, 1, 5, 2, 6, 3, 7, 8, 12, 9, 13, 10, 14, 11, 15), w = wasm_i32x4_splat((128 - fu) | (fu << 16));
            v128_t A = wasm_i32x4_dot_i16x8(wasm_u16x8_extend_low_u8x16(t0), w), B = wasm_i32x4_dot_i16x8(wasm_u16x8_extend_high_u8x16(t0), w); // x 128
            v128_t both = wasm_i16x8_narrow_i32x4(A, B); c = wasm_f32x4_mul(c, wasm_f32x4_convert_i32x4(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(both, both, 0, 4, 1, 5, 2, 6, 3, 7), PAIR(128 - fv, fv)))); }
          c = wasm_f32x4_add(wasm_f32x4_mul(c, c), shine);
          if (lm) { int i = La >> 16, j = Lb >> 16, fa = (La >> 9) & 127, fb = (Lb >> 9) & 127; const u16 *p = lm + (j * ls + i) * 4; La += dA_; Lb += dB_; v128_t A = wasm_v128_load(p), B = wasm_v128_load(p + ls * 4), w = PAIR(128 - fa, fa);
            A = wasm_i32x4_shr(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(A, A, 0, 4, 1, 5, 2, 6, 3, 7), w), 7); B = wasm_i32x4_shr(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(B, B, 0, 4, 1, 5, 2, 6, 3, 7), w), 7); v128_t both = wasm_i16x8_narrow_i32x4(A, B);
            v128_t l = wasm_f32x4_convert_i32x4(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(both, both, 0, 4, 1, 5, 2, 6, 3, 7), PAIR(128 - fb, fb))); c = wasm_f32x4_mul(c, wasm_f32x4_mul(l, l)); } // 15 bits x 128
          else c = wasm_f32x4_mul(c, flat);
          op[x] = film(c);
        }
      }
    }
  }
}
// Mirrors: the room once more, seen from behind the glass, only where the mirror is on screen.
static f32 *zb2; static u32 *ib2; API(mirrors) void mirrors(f32 *z, u32 *i) { zb2 = z; ib2 = i; }
API(reflect) void reflect(int y0, int y1) {
  if (mg < 0) return; const Group *g = &G[mg]; const Vert *v = V + g->v; const u8 *t = T + g->t * 3; V3 n = {0, 0, 0}, p = {0, 0, 0}; f32 best = 0;
  for (int i = 0; i < g->tc; i++, t += 3) { V3 a = pos(v + t[0], 0), c = cross(sub(pos(v + t[1], 0), a), sub(pos(v + t[2], 0), a)); f32 l = sqrtf(c.x * c.x + c.y * c.y + c.z * c.z); f32 d = c.x * (cp[0] - a.x) + c.y * (cp[1] - a.y) + c.z * (cp[2] - a.z); if (l > best && d > 0) { best = l; n = (V3){c.x / l, c.y / l, c.z / l}; p = a; } }
  if (best == 0) return; mp4[0] = n.x; mp4[1] = n.y; mp4[2] = n.z; mp4[3] = n.x * p.x + n.y * p.y + n.z * p.z;
  f32 keep[12]; for (int i = 0; i < 3; i++) keep[i] = cp[i]; for (int i = 0; i < 9; i++) keep[3 + i] = R[i];
  f32 d = 2 * (n.x * cp[0] + n.y * cp[1] + n.z * cp[2] - mp4[3]); cp[0] -= d * n.x; cp[1] -= d * n.y; cp[2] -= d * n.z;
  for (int i = 0; i < 9; i += 3) { f32 k = 2 * (R[i] * n.x + R[i + 1] * n.y + R[i + 2] * n.z); R[i] -= k * n.x; R[i + 1] -= k * n.y; R[i + 2] -= k * n.z; }
  f32 *z = zb; u32 *im = ib; zb = zb2; ib = ib2; flip = 1; int a = m0 < y0 ? y0 : m0, b = m1 > y1 ? y1 : m1; raster(a, b);
  for (int i = a * S; i < b * S; i++) { u32 id = im[i]; if (!id || mats[G[(id >> 7) - 1].mat].glass != 2) ib[i] = SKIP; }
  shade(a, b); zb = z; ib = im; flip = 0; for (int i = 0; i < 3; i++) cp[i] = keep[i]; for (int i = 0; i < 9; i++) R[i] = keep[3 + i];
}
// window panes: a thin veil over what lies behind
API(glass) void glass(int y0, int y1, int r, int g, int b, int a) {
  Y0 = y0; Y1 = y1; blend = 1; blendA = wasm_i16x8_splat(a); blendC = wasm_i16x8_make(r, g, b, 255, r, g, b, 255); f32 hw = fmaxf(cx, W - cx), li = 1 / sqrtf(F * F + hw * hw);
  for (int i = 0; i < nG; i++) if (mats[G[i].mat].glass == 1) { V3 p = view(centre(&G[i])); if (p.z < NEAR - G[i].rad || (p.z * hw - fabsf(p.x) * F) * li < -G[i].rad) continue; group(i); } blend = 0;
}

/* ---------- light ---------- */
static f32 *sm; static int SN; static f32 sr[9]; // shadow picture as seen from the sun
#define SHALF 17.f
static inline V3 sunSpace(V3 p) { f32 x = p.x - 6.5f, y = p.y - 2.f, z = p.z - 7.f; f32 k = SN / (2 * SHALF); return (V3){(sr[0] * x + sr[1] * y + sr[2] * z) * k + SN * .5f, (sr[3] * x + sr[4] * y + sr[5] * z) * k + SN * .5f, sr[6] * x + sr[7] * y + sr[8] * z}; }
API(shadows) void shadows(f32 *buf, int n, f32 dx, f32 dy, f32 dz) { // d: towards the sun
  sm = buf; SN = n; f32 l = 1 / sqrtf(dx * dx + dz * dz + 1e-9f); f32 ux = -dz * l, uz = dx * l; sr[0] = ux; sr[1] = 0; sr[2] = uz; sr[6] = dx; sr[7] = dy; sr[8] = dz; sr[3] = dy * uz - 0; sr[4] = dz * ux - dx * uz; sr[5] = -dy * ux;
  for (int i = 0; i < n * n; i++) sm[i] = -1e9f;
  for (int gi = 0; gi < nG; gi++) {
    const Group *g = &G[gi]; const Mat *m = &mats[g->mat]; if (m->glass == 1 || m->sky || g->door || (g->atlas > 1 && !m->leaf)) continue; int leaf = m->leaf; V3 s[64]; for (int i = 0; i < g->vc; i++) s[i] = sunSpace(pos(V + g->v + i, g->door)); const u8 *t = T + g->t * 3;
    for (int i = 0; i < g->tc; i++, t += 3) {
      V3 a = s[t[0]], b = s[t[1]], c = s[t[2]]; f32 ar = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y); if (fabsf(ar) < 1e-6f) continue; f32 inv = 1 / ar, zx = ((b.z - a.z) * (c.y - a.y) - (c.z - a.z) * (b.y - a.y)) * inv, zy = ((c.z - a.z) * (b.x - a.x) - (b.z - a.z) * (c.x - a.x)) * inv;
      int y0 = (int)ceilf(fmaxf(fminf(a.y, fminf(b.y, c.y)), 0) - .5f), y1 = (int)ceilf(fminf(fmaxf(a.y, fmaxf(b.y, c.y)), n) - .5f); SV A = {a.x, a.y, 0}, B = {b.x, b.y, 0}, C = {c.x, c.y, 0}; const SV *E[3][2] = {{&A, &B}, {&B, &C}, {&C, &A}}; if (y0 < 0) y0 = 0;
      for (int y = y0; y < y1; y++) { f32 yc = y + .5f, lo = 1e9f, hi = -1e9f; for (int e = 0; e < 3; e++) { const SV *p = E[e][0], *q = E[e][1]; if ((p->y <= yc) != (q->y <= yc)) { f32 x = edgeX(p, q, yc); lo = fminf(lo, x); hi = fmaxf(hi, x); } } int x0 = (int)ceilf(fmaxf(lo, 0) - .5f), x1 = (int)ceilf(fminf(hi, n) - .5f); if (x0 < 0) x0 = 0; f32 z = a.z + (yc - a.y) * zy + (x0 + .5f - a.x) * zx; f32 *p = sm + y * n; for (int x = x0; x < x1; x++, z += zx) if (z > p[x] && (!leaf || ((x * 7 + y * 13) & 3) < 2)) p[x] = z; }
    }
  }
}
static V3 normal(const Vert *v) { f32 x = v->n0 / 127.f, y = v->n1 / 127.f, z = 1 - fabsf(x) - fabsf(y); if (z < 0) { f32 t = (1 - fabsf(y)) * (x < 0 ? -1 : 1); y = (1 - fabsf(x)) * (y < 0 ? -1 : 1); x = t; } f32 l = 1 / sqrtf(x * x + y * y + z * z); return (V3){x * l, y * l, z * l}; }
API(sunlight) void sunlight(int atlas) { // how much direct sun reaches every point of a light map, 0..255
  int n = LS[atlas]; u8 *o = sunv[atlas]; for (int i = 0; i < n * n; i++) o[i] = 0;
  for (int gi = 0; gi < nG; gi++) {
    const Group *g = &G[gi]; if (g->atlas != atlas) continue; const Vert *v = V + g->v; const u8 *t = T + g->t * 3;
    for (int i = 0; i < g->tc; i++, t += 3) {
      const Vert *q[3] = {v + t[0], v + t[1], v + t[2]}; V3 N[3], P[3]; f32 X[3], Y[3], D[3], K = n / 65535.f; int any = 0;
      for (int j = 0; j < 3; j++) { N[j] = normal(q[j]); D[j] = N[j].x * sr[6] + N[j].y * sr[7] + N[j].z * sr[8]; if (D[j] > 0 || g->two) any = 1; V3 w = pos(q[j], 0); w.x += N[j].x * .025f; w.y += N[j].y * .025f; w.z += N[j].z * .025f; P[j] = sunSpace(w); X[j] = q[j]->lu * K; Y[j] = q[j]->lv * K; }
      if (!any) continue; f32 ar = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (fabsf(ar) < 1e-7f) continue; f32 inv = 1 / ar, len = 0; for (int j = 0; j < 3; j++) { int j1 = (j + 1) % 3; f32 e = (X[j1] - X[j]) * (X[j1] - X[j]) + (Y[j1] - Y[j]) * (Y[j1] - Y[j]); len = fmaxf(len, e); } f32 pad = sqrtf(len) * fabsf(inv) * .75f; // reach a little over the edge
      int x0 = (int)fmaxf(0, floorf(fminf(X[0], fminf(X[1], X[2])) - 1)), x1 = (int)fminf(n - 1, fmaxf(X[0], fmaxf(X[1], X[2])) + 1), y0 = (int)fmaxf(0, floorf(fminf(Y[0], fminf(Y[1], Y[2])) - 1)), y1 = (int)fminf(n - 1, fmaxf(Y[0], fmaxf(Y[1], Y[2])) + 1); if (pad > .6f) pad = .6f;
      for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        f32 px = x + .5f - X[0], py = y + .5f - Y[0], b = (px * (Y[2] - Y[0]) - py * (X[2] - X[0])) * inv, c = (py * (X[1] - X[0]) - px * (Y[1] - Y[0])) * inv, a = 1 - b - c; if (a < -pad || b < -pad || c < -pad) continue;
        f32 d = a * D[0] + b * D[1] + c * D[2]; if (g->two) d = fabsf(d) * .6f; if (d <= 0) continue; f32 sx = a * P[0].x + b * P[1].x + c * P[2].x - .5f, sy = a * P[0].y + b * P[1].y + c * P[2].y - .5f, sz = a * P[0].z + b * P[1].z + c * P[2].z + .02f;
        f32 fx = floorf(sx), fy = floorf(sy); int ix = (int)fx, iy = (int)fy; f32 vis = 1; if (ix >= 0 && iy >= 0 && ix < SN - 1 && iy < SN - 1) { const f32 *p = sm + iy * SN + ix; fx = sx - fx; fy = sy - fy; vis = ((sz >= p[0]) * (1 - fx) + (sz >= p[1]) * fx) * (1 - fy) + ((sz >= p[SN]) * (1 - fx) + (sz >= p[SN + 1]) * fx) * fy; }
        int val = (int)(vis * fminf(d, 1) * 255); u8 *w = &o[y * n + x]; if (val > *w) *w = val;
      }
    }
  }
}
// day: sky colour, lamp: lamp colour, sun: sun colour, all linear. Stored as square roots.
API(relight) void relight(int atlas, f32 dr, f32 dg, f32 db, f32 lr, f32 lg, f32 lb, f32 sr_, f32 sg, f32 sb, f32 *lut) { // lut: 256 day values, then 256 lamp values
  int n = LS[atlas] * LS[atlas]; const u8 *r = raw[atlas], *s = sunv[atlas]; u16 *o = LM[atlas]; v128_t D = wasm_f32x4_make(dr, dg, db, 0), L = wasm_f32x4_make(lr, lg, lb, 0), SU = wasm_f32x4_make(sr_ / 255, sg / 255, sb / 255, 0), K = wasm_f32x4_splat(32767.f * 32767.f / LRANGE), M = wasm_f32x4_splat(32767);
  for (int i = 0; i < n; i++, r += 4, o += 4) {
    f32 a = lut[r[0]], b = lut[r[1]], c = lut[r[2]], g = (a * .3f + b * .55f + c * .15f) * .4f; v128_t v = wasm_f32x4_mul(wasm_f32x4_make(a * .6f + g, b * .6f + g, c * .6f + g, 0), D);
    v = wasm_f32x4_add(v, wasm_f32x4_mul(L, wasm_f32x4_splat(lut[256 + r[3]]))); if (s[i]) v = wasm_f32x4_add(v, wasm_f32x4_mul(SU, wasm_f32x4_splat(s[i])));
    v = wasm_f32x4_pmin(M, wasm_f32x4_sqrt(wasm_f32x4_mul(v, K))); v128_t w = wasm_i32x4_trunc_sat_f32x4(v); w = wasm_u16x8_narrow_i32x4(w, w); wasm_v128_store64_lane(o, w, 0);
  }
}
/* ---------- many pictures from slightly shifted places average into smooth edges ---------- */
API(gather) void gather(u16 *sum, int n, int y0, int y1, int first) { for (int i = y0 * S; i < y1 * S; i += 2) { v128_t v = wasm_u16x8_extend_low_u8x16(wasm_v128_load64_zero(out + i)); if (!first) v = wasm_i16x8_add(v, wasm_v128_load(sum + i * 4)); wasm_v128_store(sum + i * 4, v); } }
API(settle) void settle(const u16 *sum, u32 *dst, int n, int y0, int y1) { v128_t k = wasm_f32x4_splat(1.f / n), h = wasm_f32x4_splat(.5f); for (int y = y0; y < y1; y++) for (int x = 0; x < W; x += 2) { v128_t v = wasm_v128_load(sum + (y * S + x) * 4), a = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_add(h, wasm_f32x4_mul(k, wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(v))))), b = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_add(h, wasm_f32x4_mul(k, wasm_f32x4_convert_i32x4(wasm_u32x4_extend_high_u16x8(v))))); v128_t p = wasm_i16x8_narrow_i32x4(a, b); p = wasm_u8x16_narrow_i16x8(p, p); if (x + 1 < W) wasm_v128_store64_lane(dst + y * W + x, p, 0); else dst[y * W + x] = wasm_i32x4_extract_lane(p, 0); } }
API(copy) void copy(u32 *dst, int y0, int y1) { for (int y = y0; y < y1; y++) for (int x = 0; x < W; x++) dst[y * W + x] = out[y * S + x]; }
