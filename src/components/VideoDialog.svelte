<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import type { Race, Runner } from '../lib/race';
  import type { Route } from '../lib/route';
  import { makeScene, record, videoFormat, VW, VH, type Scene } from '../lib/video';

  let { race, route, runners, onclose }: { race: Race; route: Route; runners: Runner[]; onclose: () => void } =
    $props();

  let dialog = $state<HTMLDialogElement>();
  let canvas = $state<HTMLCanvasElement>();
  let scene = $state.raw<Scene | null>(null);
  let phase = $state<'prep' | 'idle' | 'recording' | 'done' | 'error'>('prep');
  let progress = $state(0);
  let error = $state('');
  let url = $state<string | null>(null);
  let file = $state.raw<File | null>(null);
  let abort: AbortController | null = null;
  const fmt = videoFormat();
  const group = $derived(runners.length > 1);
  const canShare = $derived(!!file && !!navigator.canShare && navigator.canShare({ files: [file] }));

  onMount(async () => {
    dialog?.showModal();
    if (!fmt) {
      phase = 'error';
      error = 'Browser ini belum bisa merekam video. Coba Chrome, Edge, Safari, atau Firefox versi terbaru.';
      return;
    }
    scene = await makeScene(race, route, runners);
    // Preview: the last frame, where everyone has arrived.
    if (canvas) scene.draw(canvas.getContext('2d') as CanvasRenderingContext2D, scene.frames - 1);
    phase = 'idle';
  });

  onDestroy(() => {
    abort?.abort();
    if (url) URL.revokeObjectURL(url);
  });

  async function start() {
    if (!scene || !canvas || !fmt) return;
    if (url) URL.revokeObjectURL(url);
    url = null;
    file = null;
    phase = 'recording';
    progress = 0;
    abort = new AbortController();
    try {
      const blob = await record(canvas, scene, (f) => (progress = f), abort.signal);
      const who = group ? `grup-${runners.length}` : runners[0].bib;
      file = new File([blob], `lawu-splits-replay-${race.cat}-${who}.${fmt.ext}`, { type: blob.type });
      url = URL.createObjectURL(blob);
      phase = 'done';
    } catch (e) {
      if ((e as Error).name === 'AbortError') phase = 'idle';
      else {
        phase = 'error';
        error = `Gagal merekam: ${(e as Error).message}`;
      }
    } finally {
      abort = null;
    }
  }

  async function share() {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: `Replay ${race.cat}` });
    } catch {
      /* cancelled */
    }
  }

  function close() {
    abort?.abort();
    dialog?.close();
  }
</script>

<dialog class="vdlg" bind:this={dialog} onclose={onclose} aria-label="Video replay">
  <div class="vbox">
    <div class="stage">
      <canvas bind:this={canvas} width={VW} height={VH} class:hidden={phase === 'done'} aria-hidden="true"></canvas>
      {#if phase === 'done' && url}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={url} controls autoplay loop playsinline muted></video>
      {/if}
      {#if phase === 'prep'}<p class="muted over">Menyiapkan…</p>{/if}
    </div>
    <div class="side">
      <h2>Video replay</h2>
      <p class="muted">
        Video 9:16 (1080 × 1920), sekitar {scene ? Math.round(scene.seconds) : 22} detik:
        {group ? `${runners.length} anggota grup` : runners[0].name} bergerak di rute bersama semua pelari {race.cat}.
      </p>
      {#if phase === 'recording'}
        <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress * 100)}>
          <i style:width="{progress * 100}%"></i>
        </div>
        <p class="muted small">Merekam… biarkan tab ini tetap terbuka sampai selesai, supaya videonya tidak patah-patah.</p>
      {:else if phase === 'error'}
        <p class="err">{error}</p>
      {:else if phase === 'done' && fmt?.ext === 'webm'}
        <p class="muted small">
          Browser ini menyimpan dalam format WebM. Sebagian aplikasi di ponsel (mis. Instagram) hanya menerima MP4;
          rekam dari Chrome versi terbaru atau Safari untuk MP4.
        </p>
      {/if}
      <div class="acts">
        {#if phase === 'done'}
          {#if canShare}<button class="btn" type="button" onclick={share}>Bagikan</button>{/if}
          <a class="btn" class:ghost={canShare} href={url} download={file?.name}>Unduh {fmt?.ext.toUpperCase()}</a>
          <button class="btn ghost" type="button" onclick={start}>Rekam ulang</button>
        {:else if phase === 'recording'}
          <button class="btn ghost" type="button" onclick={() => abort?.abort()}>Batalkan</button>
        {:else}
          <button class="btn" type="button" onclick={start} disabled={phase !== 'idle'}>Buat video</button>
        {/if}
        <button class="btn ghost" type="button" onclick={close}>Tutup</button>
      </div>
    </div>
  </div>
</dialog>

<style>
  .vdlg {
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: var(--surface);
    color: var(--ink);
    max-width: min(760px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.35);
  }

  .vdlg::backdrop {
    background: rgb(10 10 9 / 0.7);
  }

  .vbox {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 24px;
    padding: 20px;
  }

  .stage {
    position: relative;
    width: min(320px, calc((100dvh - 64px) * 9 / 16));
    aspect-ratio: 9 / 16;
    background: #111110;
    border-radius: 4px;
    overflow: hidden;
  }

  canvas,
  video {
    display: block;
    width: 100%;
    height: 100%;
  }

  .hidden {
    display: none;
  }

  .over {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 200px;
  }

  .small {
    font-size: 13px;
  }

  .err {
    color: var(--neg);
  }

  .bar {
    height: 8px;
    background: var(--field-2);
    border-radius: 4px;
    overflow: hidden;
  }

  .bar i {
    display: block;
    height: 100%;
    background: var(--accent-strong);
  }

  .acts {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
  }

  .acts .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }

  @media (max-width: 640px) {
    .vbox {
      grid-template-columns: 1fr;
      padding: 14px;
      gap: 14px;
    }
    .stage {
      width: min(100%, calc((100dvh - 300px) * 9 / 16));
      margin: 0 auto;
    }
    .side {
      min-width: 0;
    }
    .side h2,
    .side > p.muted:not(.small) {
      display: none;
    }
    .acts {
      flex-direction: row;
      flex-wrap: wrap;
      margin-top: 0;
    }
    .acts .btn {
      flex: 1;
      padding: 0 8px;
    }
  }
</style>
