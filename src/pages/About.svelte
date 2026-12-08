<script lang="ts">
  import type { Race } from '../lib/race';
  import { dur, km, num, clock } from '../lib/format';
  import { TOGETHER_TOL } from '../lib/stats';

  let { race }: { race: Race } = $props();

  const updated = $derived(new Date(race.updated));
</script>

<section class="intro">
  <h1>Tentang data</h1>
  <p class="lede">
    Cara angka-angka di situs ini dihitung, dan batasannya. Bagian ini sengaja dibuat terus terang: semua angka di
    sini berasal dari catatan waktu, bukan dari aturan resmi lomba.
  </p>
</section>

<div class="cols">
  <section class="section">
    <h2>Sumber</h2>
    <p>
      Catatan waktu diambil dari live timing publik Siksorogo Lawu Ultra 2026, lalu disimpan sebagai snapshot statis.
      Snapshot {race.cat} terakhir diperbarui {updated.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })}
      WIB. Situs ini tidak memanggil server penyelenggara saat dibuka.
    </p>
    <p>
      Nama peserta ditampilkan dengan izin penyelenggara, dirapikan hanya dari segi spasi dan huruf besar-kecil.
      Selain nama, yang dipakai hanya nomor BIB, jenis kelamin, status, dan jam lewat checkpoint.
    </p>
    <p>
      Garis rute di peta berasal dari GPX resmi SLU 2025 (15K: SLU 2023). Untuk 50K, 80K, dan 120K, ruas pendakian
      disesuaikan dengan rute 2026 lewat Cemoro Sewu, memakai jalur Cemoro Sewu dari GPX 120K 2025. Peta dasar dari
      OpenTopoMap dan OpenStreetMap, dimuat hanya saat peta dibuka.
    </p>
  </section>

  <section class="section">
    <h2>Pembersihan</h2>
    <ul>
      <li>Peserta <i>sweeper</i> tidak dihitung. Peserta tanpa catatan sama sekali dianggap tidak start.</li>
      <li>Status <i>Run</i> yang tidak pernah tercatat di finish dihitung tidak finish, sama seperti DNF dan lewat COT.</li>
      <li>
        Di 50K, 174 catatan “Pos 5 Cemoro Sewu” sebenarnya catatan BC Cemoro Sewu (BC kosong, dan jarak ke puncak
        lebih dari 100 menit). Catatan ini dipindahkan ke BC.
      </li>
      <li>
        Catatan yang “melompat” lebih dari satu checkpoint pada peserta yang tidak finish dianggap pemindaian saat
        evakuasi dan diabaikan.
      </li>
      <li>Catatan yang lebih awal dari checkpoint sebelumnya diabaikan.</li>
    </ul>
  </section>

  <section class="section">
    <h2>Cara menghitung</h2>
    <ul>
      <li>
        <b>Waktu</b> dihitung dari pistol start (gun time), sama dengan dasar klasemen dan status COT resmi. Chip time
        dihitung dari saat melewati garis start.
      </li>
      <li>
        <b>Pelari setara</b> adalah pelari yang tiba di checkpoint yang sama pada jam paling dekat. Rapor
        membandingkan tiap segmen dengan ±50 pelari setara. Prediksi memakai 6% pelari terdekat (minimal 20,
        maksimal 60).
      </li>
      <li>
        <b>Rencana split</b> memakai ±5% finisher dengan waktu finish paling dekat dengan target, lalu mengambil
        median dan rentang tengah jam tiba mereka di setiap checkpoint.
      </li>
      <li>
        <b>Teman seperjalanan</b>: selisih ≤ {TOGETHER_TOL[race.cat]} detik di {race.cat}, di dua checkpoint
        berturut-turut atau lebih. Toleransinya lebih longgar di kategori yang lebih panjang.
      </li>
      <li>Tidak ada model statistik; semua jawaban adalah apa yang benar-benar terjadi pada pelari 2026.</li>
    </ul>
  </section>

  <section class="section">
    <h2>Batasan</h2>
    <ul>
      <li>
        <b>COT tidak dipublikasikan di API.</b> Angka COT di situs ini disimpulkan dari finisher resmi terakhir dan
        peserta berstatus lewat COT.
      </li>
      <li>Sebagian label KM tidak tercantum atau tampak tidak akurat, jadi analisis memakai waktu, bukan pace per km.</li>
      <li>
        <b>Posisi di peta adalah perkiraan.</b> Tidak ada data GPS pelari; di antara dua checkpoint posisi dihitung
        dari jam scan dengan kecepatan merata, dengan tanjakan dihitung lebih lambat (100 m naik setara 1 km datar).
        Checkpoint diletakkan menurut lokasinya di jalur, bukan label KM-nya. Garis rute 2025 bisa sedikit berbeda dari
        rute 2026: di 80K dan 120K putaran awal mengikuti rute 2025 lewat Beruk, dan ruas Pos 5 → puncak digambar lurus.
      </li>
      <li>Tahun depan rute, cuaca, dan COT bisa berbeda. Anggap hasil prediksi dan rencana sebagai patokan, bukan janji.</li>
      <li>Kategori dengan sedikit peserta (120K, dan wanita di 80K/120K) memberi angka yang lebih kasar.</li>
    </ul>
  </section>
</div>

<section class="section">
  <header>
    <div>
      <h2>Checkpoint {race.cat}</h2>
      <p class="lede">
        Start {clock(race.gun, 0, true)} WIB.
        {#if race.cot}
          Perkiraan COT: {race.cot.m === race.cot.f
            ? dur(race.cot.m, false)
            : `${dur(race.cot.m, false)} (pria), ${dur(race.cot.f, false)} (wanita)`}.
        {:else}
          Tidak ada COT yang terlihat di data.
        {/if}
      </p>
    </div>
  </header>
  <table class="data">
    <thead>
      <tr><th>Checkpoint</th><th>Jarak</th><th class="r">Tercatat</th></tr>
    </thead>
    <tbody>
      {#each race.gates as g, i (i)}
        <tr>
          <td>{g.name}</td>
          <td class="muted">{g.km == null ? 'tidak tercantum' : km(g.km)}</td>
          <td class="r">{num(race.gateTimes[i].length)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .intro {
    padding: 18px 0 8px;
  }

  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 48px;
  }

  @media (max-width: 760px) {
    .cols {
      grid-template-columns: 1fr;
    }
  }

  .cols h2 {
    margin-bottom: 10px;
  }

  .cols p + p {
    margin-top: 10px;
  }

  p,
  li {
    max-width: 66ch;
    color: var(--ink);
  }

  ul {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 8px;
  }
</style>
