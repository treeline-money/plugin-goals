<script lang="ts">
  /** A web address, or a file. A plugin can't open files later on, so a small copy of it is kept. */
  interface Props {
    value: string | null;
    onproblem: (message: string) => void;
  }
  let { value = $bindable(), onproblem }: Props = $props();

  const WIDEST = 800;
  let chosen = $derived(value?.startsWith("data:") ?? false);

  async function choose(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = ""; // So that the same file can be chosen again
    if (!file) return;
    const address = URL.createObjectURL(file);
    try {
      const picture = new Image();
      picture.src = address;
      await picture.decode();
      const scale = Math.min(1, WIDEST / picture.naturalWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(picture.naturalWidth * scale);
      canvas.height = Math.round(picture.naturalHeight * scale);
      const context = canvas.getContext("2d")!;
      context.fillStyle = "white"; // JPEG has no see-through
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      value = canvas.toDataURL("image/jpeg", 0.8);
    } catch {
      onproblem("This file can't be opened as a picture");
    } finally {
      URL.revokeObjectURL(address);
    }
  }
</script>

<div class="picture">
  <span class="picture-label">Picture (optional)</span>
  <div class="picture-row">
    {#if chosen}
      <img src={value} alt="" />
      <button type="button" onclick={() => (value = null)}>Remove</button>
    {:else}
      <input type="text" bind:value placeholder="https://..." aria-label="Address of a picture" />
      <label class="choose">
        Choose file
        <input type="file" accept="image/*" onchange={choose} />
      </label>
    {/if}
  </div>
</div>

<style>
  .picture {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .picture-label {
    font-size: 13px;
    color: var(--text-primary);
  }

  .picture-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  input[type="text"] {
    flex: 1;
    min-width: 0;
    padding: 8px;
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    color: var(--text-primary);
    font-family: inherit;
    font-size: 14px;
  }

  input[type="file"] {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }

  img {
    width: 96px;
    height: 54px;
    object-fit: cover;
    border-radius: 4px;
  }

  .choose,
  button {
    position: relative;
    padding: 8px 12px;
    background: var(--bg-tertiary);
    border: 1px solid var(--border-primary);
    border-radius: 4px;
    color: var(--text-primary);
    font-family: inherit;
    font-size: 13px;
    white-space: nowrap;
    cursor: pointer;
  }

  .choose:hover,
  button:hover {
    background: var(--bg-hover);
  }

  .choose:focus-within {
    outline: 2px solid var(--border-focus);
  }
</style>
