<template>
  <div class="recipe-guide">
    <p class="recipe-name">{{ guide.title }}</p>
    <p v-if="guide.warning" class="guide-warning">{{ guide.warning }}</p>
    <ol class="guide-steps"><li v-for="(step,index) in guide.steps" :key="index"><span class="step-number">{{ index+1 }}</span><div class="step-body"><h3>{{ step.title }}</h3><p v-if="step.when" class="step-when">{{ step.when }}</p><div v-if="step.materials.length" class="step-materials"><span v-for="name in step.materials" :key="name"><GameIcon :name="name" />{{ name }}</span></div><p>{{ step.action }}</p><p class="checkpoint"><strong>Check:</strong> {{ step.check }}</p><p v-if="step.onMiss" class="miss"><strong>If it misses:</strong> {{ step.onMiss }}</p></div></li></ol>
    <div class="target-checklist"><h3>Finished-item checklist</h3><ul><li v-for="target in guide.targets" :key="target">{{ target }}</li></ul></div>
  </div>
</template>
<script setup lang="ts">
import type {CraftGuide} from './guide';
import GameIcon from './GameIcon.vue';
defineProps<{guide:CraftGuide}>();
</script>
<style scoped>
.recipe-name{color:#c7dce6;font-size:13px}.guide-warning{border-left:3px solid #d7ad6c;padding:10px 13px;background:#362e20;color:#efd1a2;font-size:12px;line-height:1.7}.guide-steps{list-style:none;margin:18px 0;padding:0!important}.guide-steps>li{display:flex;gap:14px;padding:16px 0!important;border-bottom:1px solid #344550;margin:0!important}.step-number{display:flex;align-items:center;justify-content:center;flex:0 0 30px;height:30px;border:1px solid #8c754f;border-radius:50%;color:#e5be83;font-size:13px}.step-body{min-width:0;flex:1}.step-body h3{margin:4px 0 10px!important;font-size:15px!important}.step-body p{font-size:12px;line-height:1.75;margin:9px 0}.step-when{color:#a6bdcc}.step-materials{display:flex;gap:12px;flex-wrap:wrap}.step-materials>span{display:flex;align-items:center;gap:6px;font-size:11px;color:#d5c49d}.checkpoint{background:#1c3038;padding:9px 11px;border-left:2px solid #75b5b9}.checkpoint strong{color:#9bd8d8}.miss{color:#d9bda0}.target-checklist{background:#1d2b33;padding:14px;margin:18px 0}.target-checklist h3{margin:0 0 12px!important;font-size:13px!important}.target-checklist ul{list-style:circle;padding-left:18px}.target-checklist li{font-size:12px;line-height:1.8;color:#c3d3dd}
</style>
