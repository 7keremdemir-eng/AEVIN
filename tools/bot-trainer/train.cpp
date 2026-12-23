// Tavla botu eğiticisi — kendi kendine oynayarak TD(λ) öğrenmesi.
//
//   g++ -O3 -march=native -ffast-math -pthread train.cpp -o train
//   ./train train <dakika> <iş parçacığı> <gizli katman> <çıktı.bin> [başlangıç.bin]
//   ./train bench <a.bin> <b.bin> <oyun>
//   ./train dump  <net.bin> <örnek sayısı>      → TypeScript tarafının doğrulaması için
//
// Özellik kodlaması src/bot/features.ts ile BİREBİR aynı olmak zorundadır;
// tests/unit/bot.test.ts bunu `dump` çıktısıyla denetler.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

constexpr int RAW = 196, EXTRA = 18, INPUTS = RAW + EXTRA, OUTS = 5;

struct Board {
  int8_t p[2][26];
  bool operator==(const Board& o) const { return !memcmp(p, o.p, sizeof p); }
};

struct Rng {
  uint64_t s;
  explicit Rng(uint64_t seed) : s(seed * 0x9E3779B97F4A7C15ull + 1) {}
  uint64_t next() {
    uint64_t z = (s += 0x9E3779B97F4A7C15ull);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
    return z ^ (z >> 31);
  }
  int die() { return 1 + int(next() % 6); }
  float unit() { return float(next() >> 40) / float(1 << 24); }
};

static Board initial() {
  Board b;
  memset(&b, 0, sizeof b);
  for (int s = 0; s < 2; s++) b.p[s][24] = 2, b.p[s][13] = 5, b.p[s][8] = 3, b.p[s][6] = 5;
  return b;
}

static int rear(const int8_t* x) {
  for (int i = 25; i > 0; i--)
    if (x[i]) return i;
  return 0;
}

// ---------------------------------------------------------------- hamleler

struct Gen {
  std::vector<Board> plays;
  int best = 0;
  bool bestHigh = false;

  static bool shift(Board& b, int s, int from, int to) {
    b.p[s][from]--, b.p[s][to]++;
    if (to == 0) return false;
    int8_t& foe = b.p[1 - s][25 - to];
    if (foe != 1) return false;
    foe = 0, b.p[1 - s][25]++;
    return true;
  }
  static void unshift(Board& b, int s, int from, int to, bool hit) {
    b.p[s][from]++, b.p[s][to]--;
    if (hit) b.p[1 - s][25 - to] = 1, b.p[1 - s][25]--;
  }
  void add(const Board& b, int depth, bool high) {
    if (depth < best) return;
    if (depth > best) plays.clear(), best = depth, bestHigh = high;
    else if (depth == 1 && high != bestHigh) {
      if (!high) return;
      plays.clear(), bestHigh = true;
    }
    for (const Board& q : plays)
      if (q == b) return;
    plays.push_back(b);
  }
  void walk(Board& b, int s, const int* dice, int n, int i, int limit, bool highFirst) {
    bool moved = false;
    if (i < n) {
      const int die = dice[i];
      const bool bar = b.p[s][25] > 0;
      const int back = rear(b.p[s]);
      for (int from = std::min(back, limit); from >= 1; from--) {
        if (!b.p[s][from] || (bar && from != 25)) continue;
        int to = from - die;
        if (to >= 1) {
          if (b.p[1 - s][25 - to] >= 2) continue;
        } else {
          if (back > 6 || (to < 0 && from != back)) continue;
          to = 0;
        }
        const bool hit = shift(b, s, from, to);
        moved = true;
        walk(b, s, dice, n, i + 1, n == 4 ? from : 25, highFirst);
        unshift(b, s, from, to, hit);
      }
    }
    if (!moved) add(b, i, highFirst);
  }
  void run(const Board& start, int s, int d1, int d2) {
    plays.clear(), best = 0, bestHigh = false;
    Board b = start;
    if (d1 == d2) {
      int d[4] = {d1, d1, d1, d1};
      walk(b, s, d, 4, 0, 25, true);
    } else {
      int hi[2] = {std::max(d1, d2), std::min(d1, d2)}, lo[2] = {hi[1], hi[0]};
      walk(b, s, hi, 2, 0, 25, true);
      walk(b, s, lo, 2, 0, 25, false);
    }
  }
};

// ---------------------------------------------------------------- özellikler

struct Sparse {
  int n = 0;
  int16_t idx[96];
  float val[96];
  void push(int i, float v) {
    if (v != 0.f) idx[n] = int16_t(i), val[n] = v, n++;
  }
};

static int shots(const int8_t* att, const int8_t* def) {
  uint32_t own = 0, blots = 0, blocks = 0;
  for (int p = 1; p <= 25; p++)
    if (att[p]) own |= 1u << p;
  for (int p = 1; p <= 24; p++) {
    if (def[p] == 1) blots |= 1u << (25 - p);
    else if (def[p] >= 2) blocks |= 1u << (25 - p);
  }
  if (!blots) return 0;
  const uint32_t open = ~blocks & 0x01FFFFFEu;
  const int bar = att[25];
  const uint32_t barBit = 1u << 25, field = own & ~barBit;
  int total = 0;
  for (int a = 1; a <= 6; a++)
    for (int b = 1; b <= a; b++) {
      bool hit = false;
      if (a == b) {
        if (bar == 0) {
          uint32_t m = own;
          for (int k = 0; k < 4 && !hit; k++) m = (m >> a) & open, hit = m & blots;
        } else {
          uint32_t m = (barBit >> a) & open;
          hit = m & blots;
          if (m && !hit && bar <= 3) {
            uint32_t all = bar == 1 ? field | m : m;
            for (int k = bar; k < 4 && !hit; k++) all = (all >> a) & open, hit = all & blots;
          }
        }
      } else if (bar == 0) {
        const uint32_t ma = (own >> a) & open, mb = (own >> b) & open;
        hit = (ma | mb | (ma >> b) | (mb >> a)) & blots & open;
      } else {
        const uint32_t ea = (barBit >> a) & open, eb = (barBit >> b) & open;
        hit = (ea | eb) & blots;
        if (!hit && bar == 1) {
          if (ea) hit = (((field | ea) >> b) & open & blots) != 0;
          if (!hit && eb) hit = (((field | eb) >> a) & open & blots) != 0;
        }
      }
      if (hit) total += a == b ? 1 : 2;
    }
  return total;
}

static void encode(const Board& b, int side, Sparse& out) {
  out.n = 0;
  const int8_t* who[2] = {b.p[side], b.p[1 - side]};
  float pip[2], home[2], prime[2], back[2], inHome[2], anchor[2], shut[2];
  for (int k = 0; k < 2; k++) {
    const int8_t* x = who[k];
    const int base = k * 98;
    int pips = 25 * x[25], homePts = 0, run = 0, longest = 0, homeCnt = x[0], anchors = 0;
    for (int p = 1; p <= 24; p++) {
      const int n = x[p];
      pips += p * n;
      if (p <= 6) homeCnt += n;
      if (n >= 2) {
        run++;
        if (run > longest) longest = run;
        if (p <= 6) homePts++;
        if (p >= 19) anchors++;
      } else run = 0;
      if (n) {
        const int o = base + (p - 1) * 4;
        out.push(o, 1.f);
        if (n >= 2) out.push(o + 1, 1.f);
        if (n >= 3) out.push(o + 2, 1.f);
        if (n > 3) out.push(o + 3, float(n - 3) * 0.5f);
      }
    }
    out.push(base + 96, x[25] * 0.5f);
    out.push(base + 97, x[0] / 15.f);
    pip[k] = pips / 167.f, home[k] = homePts / 6.f, prime[k] = std::min(longest, 6) / 6.f;
    back[k] = rear(x) / 25.f, inHome[k] = homeCnt / 15.f, anchor[k] = anchors / 6.f;
  }
  shut[0] = who[0][25] ? home[1] * home[1] : 0.f;
  shut[1] = who[1][25] ? home[0] * home[0] : 0.f;
  const bool contact = rear(who[0]) + rear(who[1]) > 24;
  int i = RAW;
  for (int k = 0; k < 2; k++) out.push(i++, pip[k]);
  for (int k = 0; k < 2; k++) out.push(i++, home[k]);
  for (int k = 0; k < 2; k++) out.push(i++, prime[k]);
  out.push(i++, contact ? 1.f : 0.f);
  out.push(i++, contact ? shots(who[0], who[1]) / 36.f : 0.f);
  out.push(i++, contact ? shots(who[1], who[0]) / 36.f : 0.f);
  for (int k = 0; k < 2; k++) out.push(i++, back[k]);
  for (int k = 0; k < 2; k++) out.push(i++, inHome[k]);
  for (int k = 0; k < 2; k++) out.push(i++, anchor[k]);
  for (int k = 0; k < 2; k++) out.push(i++, shut[k]);
  out.push(i++, contact ? 0.f : std::max(-1.f, std::min(1.f, (pip[1] - pip[0]) * 3.34f)));
}

// ---------------------------------------------------------------- ağ

struct Net {
  int H;
  std::vector<float> w1, b1, w2, b2;
  explicit Net(int h) : H(h), w1(INPUTS * h), b1(h), w2(h * OUTS), b2(OUTS) {}
  void init(Rng& r) {
    for (float& x : w1) x = (r.unit() - .5f) * 0.2f;
    for (float& x : b1) x = 0.05f;
    for (float& x : w2) x = (r.unit() - .5f) * 0.2f;
    b2 = {0.f, -1.2f, -4.f, -1.2f, -4.f};
  }
  void forward(const Sparse& in, float* __restrict h, float* out) const {
    memcpy(h, b1.data(), sizeof(float) * H);
    for (int k = 0; k < in.n; k++) {
      const float v = in.val[k];
      const float* __restrict w = &w1[size_t(in.idx[k]) * H];
      for (int j = 0; j < H; j++) h[j] += v * w[j];
    }
    for (int j = 0; j < H; j++) h[j] = h[j] > 0 ? h[j] : 0.f;
    for (int o = 0; o < OUTS; o++) {
      float z = b2[o];
      const float* __restrict w = &w2[size_t(o) * H];
      for (int j = 0; j < H; j++) z += w[j] * h[j];
      out[o] = 1.f / (1.f + std::exp(-z));
    }
  }
  void update(const Sparse& in, const float* target, float lr) {
    float h[512], out[OUTS], back[512] = {0};
    forward(in, h, out);
    for (int o = 0; o < OUTS; o++) {
      const float d = (target[o] - out[o]) * lr;
      float* __restrict w = &w2[size_t(o) * H];
      for (int j = 0; j < H; j++) back[j] += d * w[j], w[j] += d * h[j];
      b2[o] += d;
    }
    for (int j = 0; j < H; j++) back[j] = h[j] > 0 ? back[j] : 0.f;
    for (int k = 0; k < in.n; k++) {
      const float v = in.val[k];
      float* __restrict w = &w1[size_t(in.idx[k]) * H];
      for (int j = 0; j < H; j++) w[j] += v * back[j];
    }
    for (int j = 0; j < H; j++) b1[j] += back[j];
  }
  void save(const char* path) const {
    FILE* f = fopen(path, "wb");
    int32_t head[3] = {INPUTS, H, OUTS};
    fwrite(head, 4, 3, f);
    for (const auto* v : {&w1, &b1, &w2, &b2}) fwrite(v->data(), 4, v->size(), f);
    fclose(f);
  }
  static Net load(const char* path) {
    FILE* f = fopen(path, "rb");
    if (!f) fprintf(stderr, "acilamadi: %s\n", path), exit(1);
    int32_t head[3];
    if (fread(head, 4, 3, f) != 3 || head[0] != INPUTS) exit(2);
    Net n(head[1]);
    for (auto* v : {&n.w1, &n.b1, &n.w2, &n.b2})
      if (fread(v->data(), 4, v->size(), f) != v->size()) exit(3);
    fclose(f);
    return n;
  }
};

static void mask(const Board& b, int side, float* o) {
  if (b.p[1 - side][0] > 0) o[1] = o[2] = 0.f;
  if (b.p[side][0] > 0) o[3] = o[4] = 0.f;
}
static float equity(const float* o) { return 2 * o[0] - 1 + o[1] - o[3]; }

/** Hamle sonrası tahtayı, sıradaki rakibin gözünden değerlendirip bizim için çevirir. */
static float value(const Net& net, const Board& b, int me) {
  if (b.p[me][0] == 15) return b.p[1 - me][0] == 0 ? 2.f : 1.f;
  Sparse s;
  float h[512], o[OUTS];
  encode(b, 1 - me, s);
  net.forward(s, h, o);
  mask(b, 1 - me, o);
  return -equity(o);
}

static const Board& choose(const Net& net, const Gen& g, int side) {
  int pick = 0;
  float bestV = -9;
  for (size_t i = 0; i < g.plays.size(); i++) {
    const float v = value(net, g.plays[i], side);
    if (v > bestV) bestV = v, pick = int(i);
  }
  return g.plays[pick];
}

static void outcome(const Board& b, int winner, float* t) {
  const int8_t* l = b.p[1 - winner];
  const bool gammon = l[0] == 0;
  bool bg = false;
  if (gammon)
    for (int p = 19; p <= 25; p++) bg |= l[p] > 0;
  t[0] = 1, t[1] = gammon, t[2] = bg, t[3] = t[4] = 0;
}
static void flip(float* t) {
  const float w = t[0], a = t[1], b = t[2];
  t[0] = 1 - w, t[1] = t[3], t[2] = t[4], t[3] = a, t[4] = b;
}

// ---------------------------------------------------------------- eğitim

static std::atomic<long> games{0};

static void trainer(Net& net, uint64_t seed, double seconds, float lambda) {
  Rng rng(seed);
  Gen gen;
  std::vector<Sparse> states;
  std::vector<Board> boards;
  std::vector<int> sides;
  const auto t0 = std::chrono::steady_clock::now();
  for (;;) {
    const double el = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    if (el > seconds) return;
    const double pr = el / seconds;
    // Yüksek hızla başlayıp üstel olarak azalan öğrenme oranı
    const float lr = float(0.02 * std::pow(0.025, pr));
    Board b = initial();
    int side = int(rng.next() & 1);
    states.clear(), boards.clear(), sides.clear();
    int d1 = rng.die(), d2 = rng.die();
    while (d1 == d2) d1 = rng.die(), d2 = rng.die();
    for (int turn = 0; turn < 600; turn++) {
      states.emplace_back(), boards.push_back(b), sides.push_back(side);
      encode(b, side, states.back());
      gen.run(b, side, d1, d2);
      b = choose(net, gen, side);
      if (b.p[side][0] == 15) break;
      side ^= 1;
      d1 = rng.die(), d2 = rng.die();
    }
    if (b.p[side][0] != 15) continue;
    float g[OUTS];
    outcome(b, side, g);
    for (int t = int(states.size()) - 1; t >= 0; t--) {
      float h[512], v[OUTS];
      net.forward(states[t], h, v);
      mask(boards[t], sides[t], v);
      net.update(states[t], g, lr);
      for (int o = 0; o < OUTS; o++) g[o] = (1 - lambda) * v[o] + lambda * g[o];
      flip(g);
    }
    games++;
  }
}

static double bench(const Net& a, const Net& b, long n, int threads) {
  std::atomic<long> sum{0};
  std::vector<std::thread> ts;
  for (int t = 0; t < threads; t++)
    ts.emplace_back([&, t] {
      Rng rng(777 + t);
      Gen gen;
      for (long g = 0; g < n / threads; g++) {
        Board bd = initial();
        int side = int(g & 1);
        for (;;) {
          gen.run(bd, side, rng.die(), rng.die());
          bd = choose(side == 0 ? a : b, gen, side);
          if (bd.p[side][0] == 15) break;
          side ^= 1;
        }
        const int pts = bd.p[1 - side][0] == 0 ? 2 : 1;
        sum += side == 0 ? pts : -pts;
      }
    });
  for (auto& t : ts) t.join();
  return double(sum) / double(n / threads * threads);
}

int main(int argc, char** argv) {
  const std::string mode = argc > 1 ? argv[1] : "";
  if (mode == "train") {
    const double minutes = atof(argv[2]);
    const int threads = atoi(argv[3]), hidden = atoi(argv[4]);
    Rng rng(42);
    Net net(hidden);
    if (argc > 6) net = Net::load(argv[6]);
    else net.init(rng);
    std::vector<std::thread> ts;
    for (int t = 0; t < threads; t++)
      ts.emplace_back([&, t] { trainer(net, 1000 + t * 7919 + time(nullptr), minutes * 60, 0.7f); });
    std::thread log([&] {
      const int steps = 8;
      for (int i = 1; i <= steps; i++) {
        std::this_thread::sleep_for(std::chrono::duration<double>(minutes * 60 / steps));
        net.save(argv[5]);
        printf("%d/%d oyun=%ld\n", i, steps, games.load());
        fflush(stdout);
      }
    });
    for (auto& t : ts) t.join();
    log.join();
    net.save(argv[5]);
    printf("bitti oyun=%ld\n", games.load());
  } else if (mode == "bench") {
    const Net a = Net::load(argv[2]), b = Net::load(argv[3]);
    printf("%s vs %s: %+.4f puan/oyun\n", argv[2], argv[3], bench(a, b, atol(argv[4]), 3));
  } else if (mode == "dump") {
    const Net net = Net::load(argv[2]);
    Rng rng(99);
    Gen gen;
    Board b = initial();
    int side = 0;
    printf("[");
    for (int i = 0, n = atoi(argv[3]); i < n;) {
      gen.run(b, side, rng.die(), rng.die());
      b = rng.unit() < 0.3f ? gen.plays[rng.next() % gen.plays.size()] : choose(net, gen, side);
      if (b.p[side][0] == 15) {
        b = initial();
        continue;
      }
      side ^= 1;
      if (rng.unit() > 0.12f) continue;
      Sparse s;
      float h[512], o[OUTS];
      encode(b, side, s);
      net.forward(s, h, o);
      printf("%s{\"board\":\"", i ? ",\n" : "");
      for (int k = 0; k < 52; k++) printf("%x", b.p[k / 26][k % 26]);
      printf("\",\"side\":%d,\"shots\":[%d,%d],\"out\":[%.5f,%.5f,%.5f,%.5f,%.5f]}", side,
             shots(b.p[side], b.p[1 - side]), shots(b.p[1 - side], b.p[side]), o[0], o[1], o[2], o[3], o[4]);
      i++;
    }
    printf("]\n");
  } else if (mode == "openings") {
    const Net net = Net::load(argv[2]);
    Gen gen;
    for (int a = 1; a <= 6; a++)
      for (int c = 1; c < a; c++) {
        const Board s = initial();
        gen.run(s, 0, a, c);
        const Board& r = choose(net, gen, 0);
        printf("%d-%d:", a, c);
        for (int p = 25; p >= 0; p--)
          if (r.p[0][p] != s.p[0][p]) printf(" %d(%+d)", p, r.p[0][p] - s.p[0][p]);
        printf("\n");
      }
  } else {
    fprintf(stderr, "kullanim: train|bench|dump|openings\n");
    return 1;
  }
}
