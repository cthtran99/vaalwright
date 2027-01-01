<template>
<section class="tembrune-help"><small>USING VAALWRIGHT</small><h1>From an item to a plan</h1><h2>Check a price</h2><p>Hover a copyable item in PoE 2 and press <kbd>{{ priceKey }}</kbd>. Check the selected modifiers, then search for comparable listings. These are asking prices, so inspect the listings before buying.</p><h2>Plan the craft</h2><p>Use <strong>Plan crafting</strong> in the price panel, or press <kbd>Ctrl + Alt + X</kbd> on the item. Set the modifiers you need, then choose <strong>Find lowest cost</strong>. The total includes failed attempts and replacement bases where the odds are known.</p><p>Protect required mods is the default. Every step shows its remaining RNG. Re-copy the actual result after a different outcome; follow the updated plan before spending again. A Sanctification miss locks the item.</p><h2>Keep your builds</h2><p>Save a craft as a bookmark tab and put it in a folder. Build library accepts Mobalytics PoE 2 build links. Every equipment entry keeps its source effects and identifies any legal alternative.</p><h2>Return to hideout</h2><p><kbd>F5</kbd> sends <code>/hideout</code> while the game is focused. Change chat commands in preferences.</p><h2>Missing prices or odds</h2><p>Refresh the comparison or enter a verified quote in Prices &amp; settings. A missing quote is never a free material. Unknown reveal odds keep the full completion cost unknown.</p></section>
</template>
<script lang="ts">
import {defineComponent,computed} from 'vue';
import {AppConfig} from '../Config';
import type {PriceCheckWidget} from '../overlay/interfaces';
export default defineComponent({name:'settings.help',setup(){return{priceKey:computed(()=>AppConfig<PriceCheckWidget>('price-check')?.hotkeyLocked??'your price-check shortcut')};}});
</script>
<style scoped>
.tembrune-help{padding:30px;max-width:650px;color:#bac8b8;font:13px/1.8 'Segoe UI',sans-serif}.tembrune-help>small{font-size:10px;letter-spacing:1.5px;color:#cba381}.tembrune-help h1{font:29px Georgia,serif;color:#e8dfc7;margin:10px 0 28px}.tembrune-help h2{font:18px Georgia,serif;color:#d0bb99;margin:25px 0 8px}.tembrune-help kbd,.tembrune-help code{color:#dfbd92;background:#1b2b20;border:1px solid #465540;border-radius:4px;padding:2px 6px;font:12px 'Segoe UI',sans-serif}.tembrune-help p{margin:10px 0}
</style>
