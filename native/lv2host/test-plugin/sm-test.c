/* Pluginuri LV2 de probă pentru testele lui Studio Master (scrise pentru teste, licența MIT):
 *  - gain: mono, volumul în dB (portul „gain”);
 *  - latency: stereo, întârzie sunetul cu 64 de eșantioane și spune asta (gazda trebuie să le scoată);
 *  - needs: cere o funcție pe care nicio gazdă n-o are (gazda trebuie să-l arate ca „nu merge”). */
#include <lv2/core/lv2.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct { float *in, *out, *in2, *out2, *gain, *lat; float buf[2][64]; unsigned pos; } P;

static LV2_Handle inst(const LV2_Descriptor *d, double r, const char *b, const LV2_Feature *const *f) {
  (void)d; (void)r; (void)b; (void)f;
  return calloc(1, sizeof(P));
}
static void conn_gain(LV2_Handle h, uint32_t port, void *data) {
  P *p = h;
  if (port == 0) p->gain = data; else if (port == 1) p->in = data; else if (port == 2) p->out = data;
}
static void run_gain(LV2_Handle h, uint32_t n) {
  P *p = h;
  const float g = powf(10.f, *p->gain / 20.f);
  for (uint32_t i = 0; i < n; i++) p->out[i] = p->in[i] * g;
}
static void conn_lat(LV2_Handle h, uint32_t port, void *data) {
  P *p = h;
  switch (port) { case 0: p->in = data; break; case 1: p->in2 = data; break; case 2: p->out = data; break; case 3: p->out2 = data; break; case 4: p->lat = data; break; }
}
static void act_lat(LV2_Handle h) { P *p = h; memset(p->buf, 0, sizeof p->buf); p->pos = 0; }
static void run_lat(LV2_Handle h, uint32_t n) {
  P *p = h;
  for (uint32_t i = 0; i < n; i++) {
    float a = p->in[i], b = p->in2[i];
    p->out[i] = p->buf[0][p->pos];
    p->out2[i] = p->buf[1][p->pos];
    p->buf[0][p->pos] = a;
    p->buf[1][p->pos] = b;
    p->pos = (p->pos + 1) % 64;
  }
  if (p->lat) *p->lat = 64;
}
static void cleanup(LV2_Handle h) { free(h); }

static const LV2_Descriptor ds[] = {
  {"urn:studio-master:test#gain", inst, conn_gain, NULL, run_gain, NULL, cleanup, NULL},
  {"urn:studio-master:test#latency", inst, conn_lat, act_lat, run_lat, NULL, cleanup, NULL},
  {"urn:studio-master:test#needs", inst, conn_gain, NULL, run_gain, NULL, cleanup, NULL},
};
LV2_SYMBOL_EXPORT const LV2_Descriptor *lv2_descriptor(uint32_t i) { return i < 3 ? &ds[i] : NULL; }
