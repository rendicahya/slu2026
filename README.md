# Lawu Splits — SLU 2026

Rapor pelari, prediksi finish, dan perencana split berdasarkan hasil Siksorogo Lawu Ultra 2026
(7K, 15K, 30K, 50K, 80K, 120K). Situs statis (Svelte + Vite), tanpa backend.

Proyek independen, tidak berafiliasi dengan penyelenggara.

## Fitur

- **Rapor pelari** — cari BIB: split, posisi di tiap checkpoint, perbandingan tiap segmen dengan
  pelari yang tiba di jam yang sama, teman seperjalanan, bandingkan dua BIB. Peta perjalanan:
  rute di peta topografi dengan ruas diwarnai menurut performa, putar ulang posisi pelari dari
  pistol start, dan profil elevasi.
- **Prediksi** — pilih checkpoint dan jam tiba: peluang finish resmi, perkiraan jam finish, jam
  tiba di checkpoint berikutnya.
- **Rencana split** — pilih target finish: jam target per checkpoint (bisa dicetak sebagai pace band).
- **Ringkasan lomba** — sebaran waktu finish, di mana peserta berhenti, klasemen.

## Pengembangan

```sh
npm install
npm run dev      # server lokal
npm run check    # type check
npm test         # unit test (Node >= 23)
npm run build    # hasil di dist/
```

## Data

`public/data/<KAT>.json` adalah snapshot ringkas (nama peserta ditampilkan dengan izin penyelenggara) yang dibuat oleh
`scripts/build_data.py` dari API live result. Untuk membuat ulang:

```sh
python -I scripts/build_data.py --fetch   # unduh halaman yang belum ada ke .cache/raw, lalu build
```

Aturan pembersihan dan perkiraan COT dijelaskan di awal skrip dan di halaman *Tentang data*.

`public/data/routes/<KAT>.json` (garis rute, elevasi, dan letak checkpoint di jalur) dibuat oleh
`scripts/build_routes.py` dari GPX di `routes/` (rute resmi SLU 2025; 15K: SLU 2023). Cara menyusun rute
2026 dari GPX tersebut dijelaskan di awal skrip.

```sh
python -I scripts/build_routes.py
```

## Deploy

Setiap push ke `main` di-build dan dipublikasikan ke GitHub Pages oleh
`.github/workflows/deploy.yml`.
