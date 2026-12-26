# Billiard Web — 8-Ball vs AI

Game 8-ball pool offline (1 pemain vs AI) dengan meja billiard minimalis modern dan
garis bantu prediksi penuh berbasis simulasi fisika.

**Main langsung:** https://voltakyy.github.io/billiard-web/

## Fitur

- Meja billiard 2:1 dengan rel kayu, felt gradasi, 6 lubang, dan diamond sight.
- **Garis prediksi penuh**: semua lintasan bola (bola putih, bola sasaran, bola lain),
  pantulan bantalan, efek spin, titik tumbukan, dan ghost ball — dihitung dari mesin
  fisika yang sama dengan permainan. Berakhir di lubang → garis hijau.
- **Titik sodok** bola putih (atas/bawah/kiri/kanan) untuk topspin, backspin, dan sidespin.
- **Power** dari panjang tarikan (slingshot): tarik ke belakang lalu lepas.
- **Aturan 8-ball**: break, meja terbuka, grup solid/stripe, foul, ball-in-hand,
  bola 8 terakhir, rak ulang bila 8 masuk saat break.
- **AI lawan** (kesulitan sedang) yang menilai kandidat pukulan dengan simulasi fisika.
- Responsif untuk desktop dan HP (mouse + sentuh).

## Menjalankan

```bash
npm install
npm run dev       # dev server
npm run build     # typecheck + build produksi
npm test          # tes aturan 8-ball + simulasi AI vs AI
npm run preview   # jalankan hasil build
```

## Kontrol

- **Bidik & pukul**: tarik (drag) di meja ke belakang lalu lepas. Arah bola = kebalikan tarikan.
- **Spin**: geser titik merah di widget bola putih (kiri atas); klik dua kali untuk reset ke tengah.
- **Ball-in-hand**: saat kena foul, geser bola putih ke posisi bebas lalu lepas.
- **Reset**: tombol `R` atau tombol "Main lagi" di modal.

## Struktur

```
src/
  main.ts             input, game loop, fase permainan, HUD
  style.css           styling HUD + mobile
  game/physics.ts     fisika bola deterministik (fixed timestep 1/240s)
  game/predict.ts     kloning state + simulasi ke depan -> lintasan penuh
  game/rules.ts       aturan 8-ball (evaluateShot murni + applyShot)
  game/ai.ts          pencarian pukulan AI + penempatan ball-in-hand
  render/table.ts     gambar meja, bola, garis prediksi, ghost ball, stik
scripts/sim-test.ts   tes logika headless
```
