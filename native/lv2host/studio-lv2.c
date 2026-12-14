/*
 * studio-lv2 — gazda de pluginuri LV2 a lui Studio Master (scrisă pentru Studio Master, licența MIT).
 * Program separat (Electron nu poate încărca singur biblioteci de pluginuri); vorbește prin stdin / stdout:
 *
 *   studio-lv2 list                      → pluginurile găsite, ca JSON (pe o linie), cu porturile de control
 *   studio-lv2 run URI RATA CANALE [simbol=valoare ...] [--preset URI-preset]
 *                                        → citește eșantioane float32 întrețesute (CANALE) din stdin și scrie
 *                                          rezultatul la fel în stdout, cu aceeași lungime (întârzierea
 *                                          pluginului e scoasă). Pe stderr: „latency N”, „progress N”, „error …”.
 *   studio-lv2 presets URI               → presetările pluginului, ca JSON (cu valorile porturilor)
 *   studio-lv2 preset URI URI-preset     → valorile porturilor din presetare, ca JSON ({simbol: valoare})
 *
 * Pluginurile se caută în LV2_PATH (dacă e dat), altfel în locurile obișnuite + extensiile Flatpak
 * (org.freedesktop.LinuxAudio.Plugins.*), care pe Bazzite sunt felul obișnuit de a instala pluginuri.
 * Totul se face fără timp real: worker-ul pluginului (dacă are) rulează pe loc, în același fir.
 */
#define _GNU_SOURCE
#include <lilv/lilv.h>
#include <lv2/atom/atom.h>
#include <lv2/buf-size/buf-size.h>
#include <lv2/core/lv2.h>
#include <lv2/log/log.h>
#include <lv2/options/options.h>
#include <lv2/parameters/parameters.h>
#include <lv2/port-props/port-props.h>
#include <lv2/presets/presets.h>
#include <lv2/state/state.h>
#include <lv2/units/units.h>
#include <lv2/urid/urid.h>
#include <lv2/worker/worker.h>

#include <dirent.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define BLOCK 1024
#define ATOM_CAP 8192

/* ------------------------------------------------------------------ URID (numerele pentru URI-uri) */
static char **uris = NULL;
static uint32_t n_uris = 0;

static LV2_URID map_uri(LV2_URID_Map_Handle h, const char *uri) {
  (void)h;
  for (uint32_t i = 0; i < n_uris; i++)
    if (!strcmp(uris[i], uri)) return i + 1;
  uris = realloc(uris, (n_uris + 1) * sizeof(char *));
  uris[n_uris] = strdup(uri);
  return ++n_uris;
}
static const char *unmap_uri(LV2_URID_Unmap_Handle h, LV2_URID u) {
  (void)h;
  return u >= 1 && u <= n_uris ? uris[u - 1] : NULL;
}
static LV2_URID_Map map = {NULL, map_uri};
static LV2_URID_Unmap unmap = {NULL, unmap_uri};

/* ------------------------------------------------------------------ jurnalul pluginului → stderr */
static int log_vprintf(LV2_Log_Handle h, LV2_URID type, const char *fmt, va_list ap) {
  (void)h;
  (void)type;
  fputs("plugin: ", stderr);
  int r = vfprintf(stderr, fmt, ap);
  return r;
}
static int log_printf(LV2_Log_Handle h, LV2_URID type, const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = log_vprintf(h, type, fmt, ap);
  va_end(ap);
  return r;
}
static LV2_Log_Log logger = {NULL, log_printf, log_vprintf};

/* ------------------------------------------------------------------ worker pe loc (fără timp real) */
typedef struct {
  const LV2_Worker_Interface *iface;
  LV2_Handle handle;
  /* răspunsurile se strâng și se dau pluginului după run() */
  char resp[65536];
  uint32_t resp_len;
} Worker;
static Worker worker = {0};

static LV2_Worker_Status respond(LV2_Worker_Respond_Handle h, uint32_t size, const void *data) {
  Worker *w = (Worker *)h;
  if (w->resp_len + sizeof(uint32_t) + size > sizeof(w->resp)) return LV2_WORKER_ERR_NO_SPACE;
  memcpy(w->resp + w->resp_len, &size, sizeof(uint32_t));
  memcpy(w->resp + w->resp_len + sizeof(uint32_t), data, size);
  w->resp_len += sizeof(uint32_t) + size;
  return LV2_WORKER_SUCCESS;
}
static LV2_Worker_Status schedule(LV2_Worker_Schedule_Handle h, uint32_t size, const void *data) {
  Worker *w = (Worker *)h;
  if (!w->iface || !w->iface->work) return LV2_WORKER_ERR_UNKNOWN;
  return w->iface->work(w->handle, respond, w, size, data);
}
static void deliver_responses(Worker *w) {
  uint32_t off = 0;
  while (w->iface && w->iface->work_response && off < w->resp_len) {
    uint32_t size;
    memcpy(&size, w->resp + off, sizeof(uint32_t));
    w->iface->work_response(w->handle, size, w->resp + off + sizeof(uint32_t));
    off += sizeof(uint32_t) + size;
  }
  w->resp_len = 0;
  if (w->iface && w->iface->end_run) w->iface->end_run(w->handle);
}
static LV2_Worker_Schedule sched = {&worker, schedule};

/* ------------------------------------------------------------------ JSON */
static void json_str(FILE *f, const char *s) {
  fputc('"', f);
  for (const unsigned char *p = (const unsigned char *)(s ? s : ""); *p; p++) {
    if (*p == '"' || *p == '\\') fprintf(f, "\\%c", *p);
    else if (*p == '\n') fputs("\\n", f);
    else if (*p < 0x20) fprintf(f, "\\u%04x", *p);
    else fputc(*p, f);
  }
  fputc('"', f);
}
static void json_num(FILE *f, float v) {
  if (isfinite(v)) fprintf(f, "%.9g", v);
  else fputs("null", f);
}

/* ------------------------------------------------------------------ unde se caută pluginurile */
static void add_dir(char *buf, size_t cap, const char *dir) {
  struct stat st;
  if (stat(dir, &st) || !S_ISDIR(st.st_mode)) return;
  if (strstr(buf, dir)) return;
  if (*buf) strncat(buf, ":", cap - strlen(buf) - 1);
  strncat(buf, dir, cap - strlen(buf) - 1);
}
/* extensiile Flatpak: <rădăcină>/runtime/org.freedesktop.LinuxAudio.Plugins.*\/x86_64/<ramură>/active/files/lv2 */
static void add_flatpak(char *buf, size_t cap, const char *root) {
  char rt[1024];
  snprintf(rt, sizeof rt, "%s/runtime", root);
  DIR *d = opendir(rt);
  if (!d) return;
  struct dirent *e;
  while ((e = readdir(d))) {
    if (strncmp(e->d_name, "org.freedesktop.LinuxAudio.Plugins.", 35)) continue;
    char arch[1200];
    snprintf(arch, sizeof arch, "%s/%s/x86_64", rt, e->d_name);
    DIR *b = opendir(arch);
    if (!b) continue;
    struct dirent *br;
    while ((br = readdir(b))) {
      if (br->d_name[0] == '.') continue;
      char p[1600];
      snprintf(p, sizeof p, "%s/%s/active/files/lv2", arch, br->d_name);
      add_dir(buf, cap, p);
    }
    closedir(b);
  }
  closedir(d);
}
/* dicționarul LV2 (core.lv2, units.lv2…: ce e un compresor, un egalizator, ce e un dB) vine cu programul, în
   folderul `spec` de lângă el; pe unele sisteme (de ex. Bazzite) nu e instalat */
static void add_spec(char *path, size_t cap) {
  char exe[4096];
  ssize_t n = readlink("/proc/self/exe", exe, sizeof exe - 16);
  if (n <= 0) return;
  exe[n] = 0;
  char *sl = strrchr(exe, '/');
  if (!sl) return;
  strcpy(sl, "/spec");
  add_dir(path, cap, exe);
}
static void set_search_path(void) {
  static char path[16384];
  path[0] = 0;
  if (getenv("LV2_PATH") && *getenv("LV2_PATH")) {
    strncat(path, getenv("LV2_PATH"), sizeof path - 1);
    add_spec(path, sizeof path);
    setenv("LV2_PATH", path, 1);
    return;
  }
  const char *home = getenv("HOME");
  char tmp[1024];
  if (home) {
    snprintf(tmp, sizeof tmp, "%s/.lv2", home);
    add_dir(path, sizeof path, tmp);
  }
  const char *sys[] = {"/usr/local/lib/lv2", "/usr/local/lib64/lv2", "/usr/lib/lv2", "/usr/lib64/lv2", "/usr/lib/x86_64-linux-gnu/lv2", NULL};
  for (int i = 0; sys[i]; i++) add_dir(path, sizeof path, sys[i]);
  if (home) {
    snprintf(tmp, sizeof tmp, "%s/.local/share/flatpak", home);
    add_flatpak(path, sizeof path, tmp);
  }
  add_flatpak(path, sizeof path, "/var/lib/flatpak");
  add_spec(path, sizeof path);
  setenv("LV2_PATH", path, 1);
}

/* ------------------------------------------------------------------ lumea lilv */
static LilvWorld *world;
static LilvNode *n_audio, *n_control, *n_input, *n_output, *n_atom, *n_cv, *n_toggled, *n_integer, *n_enum, *n_log, *n_latency, *n_unit, *n_symbol_unit, *n_preset, *n_label, *n_optional_bus, *n_connopt, *n_trigger;

static const char *supported_features[] = {LV2_URID__map, LV2_URID__unmap, LV2_OPTIONS__options, LV2_BUF_SIZE__boundedBlockLength, LV2_BUF_SIZE__fixedBlockLength, LV2_BUF_SIZE__powerOf2BlockLength, LV2_LOG__log, LV2_WORKER__schedule, LV2_STATE__loadDefaultState, LV2_CORE__isLive, LV2_CORE__inPlaceBroken, "http://lv2plug.in/ns/lv2core#hardRTCapable", NULL};

static int feature_ok(const char *uri) {
  for (int i = 0; supported_features[i]; i++)
    if (!strcmp(uri, supported_features[i])) return 1;
  return 0;
}

static void init_world(void) {
  set_search_path();
  world = lilv_world_new();
  lilv_world_load_all(world);
  n_audio = lilv_new_uri(world, LV2_CORE__AudioPort);
  n_control = lilv_new_uri(world, LV2_CORE__ControlPort);
  n_input = lilv_new_uri(world, LV2_CORE__InputPort);
  n_output = lilv_new_uri(world, LV2_CORE__OutputPort);
  n_atom = lilv_new_uri(world, LV2_ATOM__AtomPort);
  n_cv = lilv_new_uri(world, LV2_CORE__CVPort);
  n_toggled = lilv_new_uri(world, LV2_CORE__toggled);
  n_integer = lilv_new_uri(world, LV2_CORE__integer);
  n_enum = lilv_new_uri(world, LV2_CORE__enumeration);
  n_log = lilv_new_uri(world, LV2_PORT_PROPS__logarithmic);
  n_latency = lilv_new_uri(world, LV2_CORE__reportsLatency);
  n_unit = lilv_new_uri(world, LV2_UNITS__unit);
  n_symbol_unit = lilv_new_uri(world, LV2_UNITS__symbol);
  n_preset = lilv_new_uri(world, LV2_PRESETS__Preset);
  n_label = lilv_new_uri(world, "http://www.w3.org/2000/01/rdf-schema#label");
  n_optional_bus = lilv_new_uri(world, LV2_CORE__isSideChain);
  n_connopt = lilv_new_uri(world, LV2_CORE__connectionOptional);
  n_trigger = lilv_new_uri(world, LV2_PORT_PROPS__trigger);
}

static const LilvPlugin *find_plugin(const char *uri) {
  LilvNode *u = lilv_new_uri(world, uri);
  const LilvPlugin *p = lilv_plugins_get_by_uri(lilv_world_get_all_plugins(world), u);
  lilv_node_free(u);
  return p;
}

/* porturile audio „principale” (fără cele de sidechain), pe direcție */
static uint32_t count_audio(const LilvPlugin *p, LilvNode *dir) {
  uint32_t n = 0, np = lilv_plugin_get_num_ports(p);
  for (uint32_t i = 0; i < np; i++) {
    const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
    if (lilv_port_is_a(p, pt, n_audio) && lilv_port_is_a(p, pt, dir) && !lilv_port_has_property(p, pt, n_optional_bus)) n++;
  }
  return n;
}

/* ------------------------------------------------------------------ list */
static int cmd_list(void) {
  const LilvPlugins *all = lilv_world_get_all_plugins(world);
  FILE *f = stdout;
  fputs("{\"path\":", f);
  json_str(f, getenv("LV2_PATH"));
  fputs(",\"plugins\":[", f);
  int first = 1;
  LILV_FOREACH(plugins, it, all) {
    const LilvPlugin *p = lilv_plugins_get(all, it);
    if (!first) fputc(',', f);
    first = 0;
    LilvNode *name = lilv_plugin_get_name(p);
    LilvNode *author = lilv_plugin_get_author_name(p);
    const LilvPluginClass *cls = lilv_plugin_get_class(p);
    fputs("{\"uri\":", f);
    json_str(f, lilv_node_as_uri(lilv_plugin_get_uri(p)));
    fputs(",\"name\":", f);
    json_str(f, name ? lilv_node_as_string(name) : "?");
    fputs(",\"author\":", f);
    json_str(f, author ? lilv_node_as_string(author) : "");
    fputs(",\"cls\":", f);
    json_str(f, cls ? lilv_node_as_string(lilv_plugin_class_get_label(cls)) : "");
    if (cls) {
      const char *cu = lilv_node_as_uri(lilv_plugin_class_get_uri(cls)), *h = strrchr(cu, '#');
      fputs(",\"kind\":", f);
      json_str(f, h ? h + 1 : cu);
      const LilvNode *pu = lilv_plugin_class_get_parent_uri(cls);
      if (pu) {
        const char *ps = lilv_node_as_uri(pu), *ph = strrchr(ps, '#');
        fputs(",\"parent\":", f);
        json_str(f, ph ? ph + 1 : ps);
      }
    }
    fputs(",\"bundle\":", f);
    char *bp = lilv_file_uri_parse(lilv_node_as_uri(lilv_plugin_get_bundle_uri(p)), NULL);
    json_str(f, bp);
    lilv_free(bp);
    fprintf(f, ",\"ains\":%u,\"aouts\":%u", count_audio(p, n_input), count_audio(p, n_output));
    /* funcțiile cerute pe care gazda nu le are → pluginul nu se poate folosi */
    LilvNodes *req = lilv_plugin_get_required_features(p);
    fputs(",\"missing\":[", f);
    int fm = 1;
    LILV_FOREACH(nodes, r, req) {
      const char *ru = lilv_node_as_uri(lilv_nodes_get(req, r));
      if (feature_ok(ru)) continue;
      if (!fm) fputc(',', f);
      fm = 0;
      json_str(f, ru);
    }
    fputc(']', f);
    lilv_nodes_free(req);
    fprintf(f, ",\"latency\":%s", lilv_plugin_has_latency(p) ? "true" : "false");
    LilvNodes *presets = lilv_plugin_get_related(p, n_preset);
    fprintf(f, ",\"presets\":%u", presets ? lilv_nodes_size(presets) : 0);
    lilv_nodes_free(presets);
    fputs(",\"ctrls\":[", f);
    uint32_t np = lilv_plugin_get_num_ports(p);
    float *mins = calloc(np, sizeof(float)), *maxs = calloc(np, sizeof(float)), *defs = calloc(np, sizeof(float));
    lilv_plugin_get_port_ranges_float(p, mins, maxs, defs);
    int fc = 1;
    for (uint32_t i = 0; i < np; i++) {
      const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
      if (!lilv_port_is_a(p, pt, n_control)) continue;
      if (!fc) fputc(',', f);
      fc = 0;
      LilvNode *pn = lilv_port_get_name(p, pt);
      fprintf(f, "{\"i\":%u,\"sym\":", i);
      json_str(f, lilv_node_as_string(lilv_port_get_symbol(p, pt)));
      fputs(",\"name\":", f);
      json_str(f, pn ? lilv_node_as_string(pn) : "");
      lilv_node_free(pn);
      fprintf(f, ",\"out\":%s", lilv_port_is_a(p, pt, n_output) ? "true" : "false");
      fputs(",\"min\":", f);
      json_num(f, mins[i]);
      fputs(",\"max\":", f);
      json_num(f, maxs[i]);
      fputs(",\"def\":", f);
      json_num(f, defs[i]);
      if (lilv_port_has_property(p, pt, n_toggled)) fputs(",\"toggled\":true", f);
      if (lilv_port_has_property(p, pt, n_integer)) fputs(",\"integer\":true", f);
      if (lilv_port_has_property(p, pt, n_log)) fputs(",\"log\":true", f);
      if (lilv_port_has_property(p, pt, n_latency)) fputs(",\"latency\":true", f);
      if (lilv_port_has_property(p, pt, n_trigger)) fputs(",\"trigger\":true", f);
      LilvNodes *units = lilv_port_get_value(p, pt, n_unit);
      if (units && lilv_nodes_size(units)) {
        const LilvNode *u = lilv_nodes_get_first(units);
        LilvNodes *sy = lilv_world_find_nodes(world, u, n_symbol_unit, NULL);
        if (sy && lilv_nodes_size(sy)) {
          fputs(",\"unit\":", f);
          json_str(f, lilv_node_as_string(lilv_nodes_get_first(sy)));
        } else if (lilv_node_is_uri(u)) {
          const char *us = lilv_node_as_uri(u), *h = strrchr(us, '#');
          fputs(",\"unit\":", f);
          json_str(f, h ? h + 1 : us);
        }
        lilv_nodes_free(sy);
      }
      lilv_nodes_free(units);
      LilvScalePoints *sp = lilv_port_get_scale_points(p, pt);
      if (sp && lilv_scale_points_size(sp)) {
        fprintf(f, ",\"enum\":%s,\"points\":[", lilv_port_has_property(p, pt, n_enum) ? "true" : "false");
        int fp = 1;
        LILV_FOREACH(scale_points, s, sp) {
          const LilvScalePoint *q = lilv_scale_points_get(sp, s);
          if (!fp) fputc(',', f);
          fp = 0;
          fputs("{\"v\":", f);
          json_num(f, lilv_node_as_float(lilv_scale_point_get_value(q)));
          fputs(",\"l\":", f);
          json_str(f, lilv_node_as_string(lilv_scale_point_get_label(q)));
          fputc('}', f);
        }
        fputc(']', f);
      }
      lilv_scale_points_free(sp);
      fputc('}', f);
    }
    fputs("]}", f);
    free(mins);
    free(maxs);
    free(defs);
    lilv_node_free(name);
    lilv_node_free(author);
  }
  fputs("]}\n", f);
  return 0;
}

/* ------------------------------------------------------------------ valorile unei presetări */
static int first_val;
static void print_port_value(const char *sym, void *user, const void *value, uint32_t size, uint32_t type) {
  (void)user;
  (void)size;
  float v;
  if (type == map_uri(NULL, LV2_ATOM__Float)) v = *(const float *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Double)) v = (float)*(const double *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Int)) v = (float)*(const int32_t *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Bool)) v = *(const int32_t *)value ? 1.0f : 0.0f;
  else return;
  if (!first_val) fputc(',', stdout);
  first_val = 0;
  json_str(stdout, sym);
  fputc(':', stdout);
  json_num(stdout, v);
}
static int cmd_preset(const char *uri, const char *preset) {
  if (!find_plugin(uri)) {
    fprintf(stderr, "error no-plugin %s\n", uri);
    return 2;
  }
  LilvNode *pu = lilv_new_uri(world, preset);
  lilv_world_load_resource(world, pu);
  LilvState *st = lilv_state_new_from_world(world, &map, pu);
  lilv_node_free(pu);
  if (!st) {
    fprintf(stderr, "error no-preset %s\n", preset);
    return 2;
  }
  first_val = 1;
  fputc('{', stdout);
  lilv_state_emit_port_values(st, print_port_value, NULL);
  fputs("}\n", stdout);
  lilv_state_free(st);
  return 0;
}

/* ------------------------------------------------------------------ presets */
static int cmd_presets(const char *uri) {
  const LilvPlugin *p = find_plugin(uri);
  if (!p) {
    fprintf(stderr, "error no-plugin %s\n", uri);
    return 2;
  }
  LilvNodes *presets = lilv_plugin_get_related(p, n_preset);
  fputs("[", stdout);
  int first = 1;
  LILV_FOREACH(nodes, i, presets) {
    const LilvNode *pr = lilv_nodes_get(presets, i);
    lilv_world_load_resource(world, pr);
    LilvNodes *labels = lilv_world_find_nodes(world, pr, n_label, NULL);
    if (!first) fputc(',', stdout);
    first = 0;
    fputs("{\"uri\":", stdout);
    json_str(stdout, lilv_node_as_uri(pr));
    fputs(",\"name\":", stdout);
    json_str(stdout, labels && lilv_nodes_size(labels) ? lilv_node_as_string(lilv_nodes_get_first(labels)) : lilv_node_as_uri(pr));
    fputs(",\"values\":{", stdout);
    LilvState *st = lilv_state_new_from_world(world, &map, pr);
    if (st) {
      first_val = 1;
      lilv_state_emit_port_values(st, print_port_value, NULL);
      lilv_state_free(st);
    }
    fputs("}}", stdout);
    lilv_nodes_free(labels);
  }
  fputs("]\n", stdout);
  lilv_nodes_free(presets);
  return 0;
}

/* ------------------------------------------------------------------ run */
typedef struct {
  LilvInstance *inst;
  float *ctrl;     /* valorile porturilor de control (pe index) */
  float **audio;   /* bufferele audio (pe index) */
  void **atoms;    /* bufferele atom (pe index) */
} Inst;

static float *ctrl_values; /* comune tuturor instanțelor */
static uint32_t n_ports;

static void set_port_value(const char *sym, void *user, const void *value, uint32_t size, uint32_t type) {
  (void)user;
  (void)size;
  LilvNode *s = lilv_new_string(world, sym);
  const LilvPlugin *p = (const LilvPlugin *)((void **)user)[0];
  const LilvPort *pt = lilv_plugin_get_port_by_symbol(p, s);
  lilv_node_free(s);
  if (!pt) return;
  uint32_t i = lilv_port_get_index(p, pt);
  if (type == map_uri(NULL, LV2_ATOM__Float)) ctrl_values[i] = *(const float *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Double)) ctrl_values[i] = (float)*(const double *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Int)) ctrl_values[i] = (float)*(const int32_t *)value;
  else if (type == map_uri(NULL, LV2_ATOM__Bool)) ctrl_values[i] = *(const int32_t *)value ? 1.0f : 0.0f;
}

static void reset_atoms(const LilvPlugin *p, Inst *in) {
  for (uint32_t i = 0; i < n_ports; i++) {
    if (!in->atoms[i]) continue;
    const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
    LV2_Atom_Sequence *seq = (LV2_Atom_Sequence *)in->atoms[i];
    if (lilv_port_is_a(p, pt, n_input)) {
      seq->atom.size = sizeof(LV2_Atom_Sequence_Body);
      seq->atom.type = map_uri(NULL, LV2_ATOM__Sequence);
    } else {
      seq->atom.size = ATOM_CAP - sizeof(LV2_Atom);
      seq->atom.type = map_uri(NULL, LV2_ATOM__Chunk);
    }
    seq->body.unit = 0;
    seq->body.pad = 0;
  }
}

static int cmd_run(int argc, char **argv) {
  if (argc < 5) {
    fprintf(stderr, "error usage\n");
    return 2;
  }
  const char *uri = argv[2];
  double rate = atof(argv[3]);
  int channels = atoi(argv[4]);
  const LilvPlugin *p = find_plugin(uri);
  if (!p) {
    fprintf(stderr, "error no-plugin %s\n", uri);
    return 2;
  }
  LilvNodes *req = lilv_plugin_get_required_features(p);
  LILV_FOREACH(nodes, r, req) {
    const char *ru = lilv_node_as_uri(lilv_nodes_get(req, r));
    if (!feature_ok(ru)) {
      fprintf(stderr, "error missing-feature %s\n", ru);
      return 3;
    }
  }
  lilv_nodes_free(req);
  n_ports = lilv_plugin_get_num_ports(p);
  uint32_t ains = count_audio(p, n_input), aouts = count_audio(p, n_output);
  if (!aouts) {
    fprintf(stderr, "error no-audio-out\n");
    return 3;
  }
  /* câte instanțe: un plugin mono pe fiecare canal; unul stereo pe un fișier mono primește același sunet pe
     ambele intrări, iar ieșirile se adună la loc */
  int ninst = (ains == 1 && aouts == 1) ? channels : 1;

  /* valorile: implicite, apoi presetarea, apoi ce s-a dat pe linia de comandă */
  ctrl_values = calloc(n_ports, sizeof(float));
  float *mins = calloc(n_ports, sizeof(float)), *maxs = calloc(n_ports, sizeof(float)), *defs = calloc(n_ports, sizeof(float));
  lilv_plugin_get_port_ranges_float(p, mins, maxs, defs);
  for (uint32_t i = 0; i < n_ports; i++) ctrl_values[i] = isfinite(defs[i]) ? defs[i] : (isfinite(mins[i]) ? mins[i] : 0.0f);
  const void *user[1] = {p};
  LV2_Feature map_f = {LV2_URID__map, &map}, unmap_f = {LV2_URID__unmap, &unmap}, log_f = {LV2_LOG__log, &logger};
  LV2_Feature sched_f = {LV2_WORKER__schedule, &sched};
  LV2_Feature bounded = {LV2_BUF_SIZE__boundedBlockLength, NULL}, fixed = {LV2_BUF_SIZE__fixedBlockLength, NULL}, pow2 = {LV2_BUF_SIZE__powerOf2BlockLength, NULL};
  LV2_Feature lds = {LV2_STATE__loadDefaultState, NULL};
  int32_t blk = BLOCK, seqsz = ATOM_CAP;
  float srate = (float)rate;
  LV2_Options_Option opts[] = {
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_PARAMETERS__sampleRate), sizeof(float), map_uri(NULL, LV2_ATOM__Float), &srate},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_BUF_SIZE__minBlockLength), sizeof(int32_t), map_uri(NULL, LV2_ATOM__Int), &blk},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_BUF_SIZE__maxBlockLength), sizeof(int32_t), map_uri(NULL, LV2_ATOM__Int), &blk},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_BUF_SIZE__nominalBlockLength), sizeof(int32_t), map_uri(NULL, LV2_ATOM__Int), &blk},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_BUF_SIZE__sequenceSize), sizeof(int32_t), map_uri(NULL, LV2_ATOM__Int), &seqsz},
      {LV2_OPTIONS_INSTANCE, 0, 0, 0, 0, NULL}};
  LV2_Feature opt_f = {LV2_OPTIONS__options, opts};
  const LV2_Feature *features[] = {&map_f, &unmap_f, &log_f, &sched_f, &bounded, &fixed, &pow2, &lds, &opt_f, NULL};

  Inst *ins = calloc(ninst, sizeof(Inst));
  for (int k = 0; k < ninst; k++) {
    ins[k].inst = lilv_plugin_instantiate(p, rate, features);
    if (!ins[k].inst) {
      fprintf(stderr, "error instantiate\n");
      return 4;
    }
    ins[k].audio = calloc(n_ports, sizeof(float *));
    ins[k].atoms = calloc(n_ports, sizeof(void *));
  }
  worker.handle = lilv_instance_get_handle(ins[0].inst);
  worker.iface = (const LV2_Worker_Interface *)lilv_instance_get_extension_data(ins[0].inst, LV2_WORKER__interface);
  if (ninst > 1 && worker.iface) {
    /* worker-ul nostru ține minte o singură instanță: pluginurile cu worker merg doar ca o singură instanță */
    ninst = 1;
  }

  /* starea implicită a pluginului, apoi presetarea */
  LilvState *def = lilv_state_new_from_world(world, &map, lilv_plugin_get_uri(p));
  if (def) {
    for (int k = 0; k < ninst; k++) lilv_state_restore(def, ins[k].inst, set_port_value, (void *)user, 0, features);
    lilv_state_free(def);
  }
  for (int a = 5; a < argc; a++) {
    if (!strcmp(argv[a], "--preset") && a + 1 < argc) {
      LilvNode *pu = lilv_new_uri(world, argv[++a]);
      lilv_world_load_resource(world, pu);
      LilvState *st = lilv_state_new_from_world(world, &map, pu);
      if (st) {
        for (int k = 0; k < ninst; k++) lilv_state_restore(st, ins[k].inst, set_port_value, (void *)user, 0, features);
        lilv_state_free(st);
      } else fprintf(stderr, "plugin: presetarea nu s-a găsit\n");
      lilv_node_free(pu);
    }
  }
  for (int a = 5; a < argc; a++) {
    char *eq = strchr(argv[a], '=');
    if (!eq || argv[a][0] == '-') continue;
    *eq = 0;
    LilvNode *s = lilv_new_string(world, argv[a]);
    const LilvPort *pt = lilv_plugin_get_port_by_symbol(p, s);
    lilv_node_free(s);
    if (pt) ctrl_values[lilv_port_get_index(p, pt)] = (float)atof(eq + 1);
    else fprintf(stderr, "plugin: portul %s nu există\n", argv[a]);
  }

  /* legarea porturilor */
  uint32_t lat_port = UINT32_MAX;
  for (int k = 0; k < ninst; k++) {
    for (uint32_t i = 0; i < n_ports; i++) {
      const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
      if (lilv_port_is_a(p, pt, n_control)) {
        if (k == 0 && lilv_port_is_a(p, pt, n_output) && lilv_port_has_property(p, pt, n_latency)) lat_port = i;
        lilv_instance_connect_port(ins[k].inst, i, &ctrl_values[i]);
      } else if (lilv_port_is_a(p, pt, n_audio) || lilv_port_is_a(p, pt, n_cv)) {
        ins[k].audio[i] = calloc(BLOCK, sizeof(float));
        lilv_instance_connect_port(ins[k].inst, i, ins[k].audio[i]);
      } else if (lilv_port_is_a(p, pt, n_atom)) {
        ins[k].atoms[i] = calloc(1, ATOM_CAP);
        lilv_instance_connect_port(ins[k].inst, i, ins[k].atoms[i]);
      } else {
        /* alt fel de port: un buffer gol, ca pluginul să nu scrie în gol */
        ins[k].audio[i] = calloc(BLOCK, sizeof(float));
        lilv_instance_connect_port(ins[k].inst, i, ins[k].audio[i]);
      }
    }
  }
  for (int k = 0; k < ninst; k++) lilv_instance_activate(ins[k].inst);

  /* întârzierea: un bloc de liniște ca să afle pluginul, apoi se scot primele `lat` eșantioane */
  float *frame_in = malloc(sizeof(float) * BLOCK * channels), *frame_out = malloc(sizeof(float) * BLOCK * channels);
  uint32_t lat = 0;
  if (lat_port != UINT32_MAX) {
    for (int k = 0; k < ninst; k++) {
      reset_atoms(p, &ins[k]);
      for (uint32_t i = 0; i < n_ports; i++)
        if (ins[k].audio[i]) memset(ins[k].audio[i], 0, BLOCK * sizeof(float));
    }
    /* fără sunet încă: doar întreb (un singur bloc de 0 eșantioane nu e permis de toate, deci blocul întreg, apoi
       pluginul se repornește ca să nu rămână nimic din el) */
    lilv_instance_run(ins[0].inst, BLOCK);
    deliver_responses(&worker);
    lat = (uint32_t)(ctrl_values[lat_port] > 0 ? ctrl_values[lat_port] + 0.5f : 0);
    for (int k = 0; k < ninst; k++) {
      lilv_instance_deactivate(ins[k].inst);
      lilv_instance_activate(ins[k].inst);
    }
  }
  fprintf(stderr, "latency %u\n", lat);
  fprintf(stderr, "layout %d %u %u\n", ninst, ains, aouts);
  fflush(stderr);

  uint64_t total_in = 0, total_out = 0, skip = lat;
  int eof = 0;
  uint64_t tail_left = lat; /* după sfârșit, încă `lat` eșantioane de liniște ca să iasă tot */
  uint64_t blocks = 0;
  while (!eof || tail_left > 0) {
    size_t got = 0;
    if (!eof) {
      got = fread(frame_in, sizeof(float) * channels, BLOCK, stdin);
      if (got < BLOCK) eof = 1;
    }
    size_t n = got;
    if (eof && n < BLOCK && tail_left > 0) {
      size_t extra = BLOCK - n;
      if (extra > tail_left) extra = tail_left;
      memset(frame_in + n * channels, 0, extra * channels * sizeof(float));
      n += extra;
      tail_left -= extra;
    }
    if (!n) break;
    total_in += got;
    /* intrările (cu zero după n: blocul are mereu BLOCK eșantioane) */
    for (int k = 0; k < ninst; k++) {
      reset_atoms(p, &ins[k]);
      uint32_t ii = 0;
      for (uint32_t i = 0; i < n_ports; i++) {
        const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
        if (!ins[k].audio[i] || !lilv_port_is_a(p, pt, n_audio) || !lilv_port_is_a(p, pt, n_input)) continue;
        float *b = ins[k].audio[i];
        if (lilv_port_has_property(p, pt, n_optional_bus)) {
          memset(b, 0, BLOCK * sizeof(float));
          continue;
        }
        int ch = ninst > 1 ? k : (int)(ii % (uint32_t)channels);
        for (size_t s = 0; s < BLOCK; s++) b[s] = s < n ? frame_in[s * channels + ch] : 0.0f;
        ii++;
      }
      lilv_instance_run(ins[k].inst, BLOCK);
      if (k == 0) deliver_responses(&worker);
    }
    /* ieșirile → canalele fișierului */
    memset(frame_out, 0, sizeof(float) * BLOCK * channels);
    for (int k = 0; k < ninst; k++) {
      uint32_t oi = 0;
      for (uint32_t i = 0; i < n_ports; i++) {
        const LilvPort *pt = lilv_plugin_get_port_by_index(p, i);
        if (!ins[k].audio[i] || !lilv_port_is_a(p, pt, n_audio) || !lilv_port_is_a(p, pt, n_output) || lilv_port_has_property(p, pt, n_optional_bus)) continue;
        float *b = ins[k].audio[i];
        if (ninst > 1) {
          if (oi == 0)
            for (size_t s = 0; s < n; s++) frame_out[s * channels + k] = b[s];
        } else if (aouts >= (uint32_t)channels) {
          if (oi < (uint32_t)channels)
            for (size_t s = 0; s < n; s++) frame_out[s * channels + oi] = b[s];
        } else {
          /* mai puține ieșiri decât canale (de ex. 1 ieșire pe stereo): aceeași ieșire pe toate canalele */
          for (int c = (int)oi; c < channels; c += (int)aouts)
            for (size_t s = 0; s < n; s++) frame_out[s * channels + c] = b[s];
        }
        if (channels < (int)aouts && ninst == 1 && oi >= (uint32_t)channels) {
          /* mai multe ieșiri decât canale (stereo pe mono): se adună */
          for (size_t s = 0; s < n; s++) frame_out[s * channels + (oi % (uint32_t)channels)] += b[s];
        }
        oi++;
      }
    }
    if (channels < (int)aouts && ninst == 1) {
      float g = (float)channels / (float)aouts;
      for (size_t s = 0; s < n * channels; s++) frame_out[s] *= g;
    }
    /* scrie, fără primele `skip` eșantioane */
    size_t from = 0;
    if (skip) {
      from = skip < n ? skip : n;
      skip -= from;
    }
    if (n > from) {
      fwrite(frame_out + from * channels, sizeof(float) * channels, n - from, stdout);
      total_out += n - from;
    }
    if (++blocks % 64 == 0) {
      fprintf(stderr, "progress %llu\n", (unsigned long long)total_in);
      fflush(stderr);
    }
  }
  fflush(stdout);
  fprintf(stderr, "done %llu %llu\n", (unsigned long long)total_in, (unsigned long long)total_out);
  for (int k = 0; k < ninst; k++) {
    lilv_instance_deactivate(ins[k].inst);
    lilv_instance_free(ins[k].inst);
  }
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "folosire: studio-lv2 list | presets URI | run URI RATA CANALE [simbol=valoare ...] [--preset URI]\n");
    return 1;
  }
  init_world();
  if (!strcmp(argv[1], "list")) return cmd_list();
  if (!strcmp(argv[1], "presets") && argc > 2) return cmd_presets(argv[2]);
  if (!strcmp(argv[1], "preset") && argc > 3) return cmd_preset(argv[2], argv[3]);
  if (!strcmp(argv[1], "run")) return cmd_run(argc, argv);
  fprintf(stderr, "error usage\n");
  return 1;
}
