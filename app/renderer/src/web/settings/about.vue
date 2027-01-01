<template>
<section class="tembrune-about"><img src="/vaalwright-mark.png" alt="Vaalwright mark" /><small>ITEM PRICING &amp; CRAFTING</small><h1>Vaalwright</h1><p>Item prices and crafting routes for Path of Exile 2.</p><dl><div><dt>Version</dt><dd>{{ Host.version.value }}</dd></div><div><dt>Price check</dt><dd>{{ priceKey }}</dd></div><div><dt>Crafting</dt><dd>Ctrl + Alt + X</dd></div><div><dt>Return to hideout</dt><dd>F5</dd></div></dl><p class="about-note">Trade listings, currency values and crafting odds change. Refresh the quote before spending. Crafts and purchases are performed by the player.</p><h2>Data &amp; licenses</h2><p>PoE2DB · poe.ninja · Mobalytics · community crafting data</p><p>Open-source and data notices are included with the app. This is an independent companion for Path of Exile 2.</p></section>
</template>
<script lang="ts">export default {name:"settings.about"};</script>
<script setup lang="ts">

import {computed} from 'vue';import {Host} from '@/web/background/IPC';import {AppConfig} from '@/web/Config';import type {PriceCheckWidget} from '@/web/overlay/interfaces';
const priceKey=computed(()=>AppConfig<PriceCheckWidget>('price-check')?.hotkeyLocked??'Not assigned');
</script>
<style scoped>
.tembrune-about{max-width:640px;padding:40px;color:#bdc8c3;font:13px/1.8 'Segoe UI',sans-serif}.tembrune-about>img{width:74px;height:74px;margin-bottom:24px}.tembrune-about>small{display:block;color:#cb9b77;letter-spacing:2px;font-size:10px}.tembrune-about h1{font:42px Georgia,serif;color:#ede6d6;margin:8px 0}.tembrune-about h2{font:20px Georgia,serif;color:#dfd5bd;margin:30px 0 8px}.tembrune-about dl{margin:30px 0;border-block:1px solid #35413e}.tembrune-about dl>div{display:flex;justify-content:space-between;padding:10px 0}.tembrune-about dd{color:#e2b594;font-variant-numeric:tabular-nums}.about-note{border-left:2px solid #9d7253;padding-left:14px}
</style>
