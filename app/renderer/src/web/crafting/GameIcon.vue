<template><img v-if="url && !failed" :src="url" :alt="name" :class="['game-icon', { large }]" loading="lazy" decoding="async" @error="attempt++" /><span v-else class="game-icon missing" aria-hidden="true">◇</span></template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ITEM_BY_REF } from '@/assets/data';
const props = defineProps<{ name: string; src?: string; large?: boolean }>();
const attempt=ref(0);
const urls=computed(()=>[...new Set([ITEM_BY_REF('ITEM',props.name)?.[0]?.icon,ITEM_BY_REF('UNIQUE',props.name)?.[0]?.icon,props.src].filter((v):v is string=>!!v))]);
const url=computed(()=>urls.value[attempt.value]??'');
const failed=computed(()=>!url.value);
watch(()=>[props.name,props.src],()=>{attempt.value=0;});
</script>
<style scoped>.game-icon{width:30px;height:30px;object-fit:contain;flex:0 0 30px;vertical-align:middle}.game-icon.large{width:52px;height:64px;flex-basis:52px}.missing{display:inline-flex;align-items:center;justify-content:center;color:#617480;font-size:19px;background:#151e25;border-radius:3px}</style>
