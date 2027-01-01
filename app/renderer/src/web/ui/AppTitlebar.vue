<template>
  <header class="tembrune-titlebar"><img src="/vaalwright-mark.png" alt="" /><strong>Vaalwright</strong><span class="titlebar-slot"><slot /></span><button class="titlebar-context" @click="emit('click')">{{ title }}</button><button class="titlebar-close" @click.stop="emit('close')" aria-label="Close panel">×</button></header>
</template>
<script setup lang="ts">
defineProps<{title?:string}>();const emit=defineEmits<{(e:'click'|'close'):void}>();
</script>
<style scoped>
.tembrune-titlebar{display:flex;align-items:center;gap:10px;min-height:48px;padding:8px 12px;background:#171b1c;border-bottom:1px solid #875c41;color:#e4ded0;font:13px 'Segoe UI',sans-serif}.tembrune-titlebar>img{width:24px;height:24px}.tembrune-titlebar>strong{font:18px Georgia,serif;letter-spacing:.2px}.titlebar-slot{display:flex;gap:6px;align-items:center;margin-left:auto}.titlebar-context{max-width:165px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:#a8b5b4;padding:4px 6px;border-left:1px solid #384342}.titlebar-close{color:#bdc5bf;font:23px Arial,sans-serif;line-height:24px;padding:0 3px}.tembrune-titlebar button:hover{color:#e6b08c}.tembrune-titlebar button:focus-visible{outline:2px solid #d69c71;outline-offset:3px}
</style>
