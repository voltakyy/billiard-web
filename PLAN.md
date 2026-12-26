# PLAN — Billiard Web (8-Ball vs AI)

Game 8-ball pool offline melawan AI, tampilan minimalis modern dengan fokus pada meja
billiard yang bagus dan garis bantu prediksi penuh.

## Keputusan final

- **Jenis**: 8-ball pool
- **Mode**: 1 pemain vs AI (offline, tanpa online/multiplayer)
- **Gaya**: minimalis modern, meja billiard jadi fokus visual
- **Platform**: desktop & HP (responsif, kontrol mouse + sentuh)
- **Tech**: Vite + TypeScript + Canvas 2D, tanpa game engine

## Fitur

1. **Meja billiard**
   - Rasio 2:1, felt dengan gradasi halus, rel kayu, 6 lubang, rel diamond sight.
   - Titik pembantu: head spot & foot spot, ghost ball, titik di setiap pantulan/tumbukan.
2. **Kontrol pukulan**
   - Bidik: tarik ke belakang (slingshot) lalu lepas untuk memukul; arah = kebalikan tarikan.
   - Titik sodok: widget bola putih (atas/bawah/kiri/kanan) → topspin/backspin + sidespin.
   - Power: panjang tarikan 0–100%, ditampilkan di HUD bawah.
3. **Garis bantu prediksi penuh**
   - Memakai mesin fisika yang sama dengan permainan (deterministik, fixed timestep).
   - Simulasi sampai semua bola berhenti: lintasan bola putih, bola sasaran, bola lain yang
     kena, semua pantulan bantalan, efek spin, titik tumbukan/pantulan, ghost ball.
   - Jika lintasan berakhir di lubang → garis berubah HIJAU.
   - Dihitung ulang saat bidik/power/titik sodok berubah; disembunyikan saat bola bergerak.
4. **Aturan 8-ball** (`src/game/rules.ts`)
   - Break, meja terbuka, grup solid (1–7) / stripe (9–15) ditentukan dari pot pertama
     setelah break. Bola 8 masuk saat break → rak diulang.
   - Foul: scratch, tidak kena bola, salah bola pertama, tidak ada bola menyentuh bantalan
     setelah kontak → giliran pindah + ball-in-hand (geser bola putih ke posisi bebas).
   - Legal pot bola grup sendiri → lanjut menembak. Hanya pot bola lawan / tidak ada pot → giliran pindah.
   - Bola 8 terakhir; sah → menang; masuk lebih awal / foul saat bola 8 → kalah.
5. **AI lawan** (`src/game/ai.ts`)
   - Cari kandidat pot (bola target × 6 lubang × variasi sudut/power/spin) + pukulan aman,
     nilai semua kandidat dengan simulasi fisika + aturan, pilih terbaik, tambah sedikit variasi.
   - Ball-in-hand AI: pilih titik yang memberi tembakan lurus ke lubang.
6. **HUD & alur game**
   - Chip pemain (grup + sisa bola, giliran aktif), chip status meja, toast pesan foul/status.
   - Modal menang/kalah + tombol Main lagi. `R` reset kapan saja.

## Struktur proyek

```
billiard-web/
  index.html
  src/main.ts           -> input, game loop, state machine fase, HUD
  src/style.css         -> styling HUD + mobile
  src/game/physics.ts   -> fisika bola deterministik (balls[id] = bola nomor id)
  src/game/predict.ts   -> kloning state + simulasi ke depan -> lintasan penuh
  src/game/rules.ts     -> state machine aturan 8-ball (evaluateShot murni + applyShot)
  src/game/ai.ts        -> pencarian pukulan AI + penempatan ball-in-hand
  src/render/table.ts   -> gambar meja, bola, garis prediksi, ghost ball, stik, penanda placing
  scripts/sim-test.ts   -> tes logika headless (aturan + AI vs AI penuh)
```

## Perintah

- `npm run dev` — jalankan dev server
- `npm run build` — typecheck (`tsc --noEmit`) + build produksi
- `npm test` — tes aturan 8-ball + simulasi 12 game AI vs AI
- `npm run preview` — jalankan hasil build

## Urutan pengerjaan

1. [x] **Fase 1** — Setup proyek + meja + fisika sandbox
2. [x] **Fase 2** — Kontrol bidik + titik sodok (spin) + power + garis prediksi penuh (hijau di lubang)
3. [x] **Fase 3** — Aturan 8-ball (foul, ball-in-hand, menang/kalah, rak ulang)
4. [x] **Fase 4** — AI lawan (pencarian kandidat + simulasi, ball-in-hand)
5. [x] **Fase 5** — HUD, responsif HP, build & tes (build lulus, `npm test` lulus, cek visual desktop + mobile)
