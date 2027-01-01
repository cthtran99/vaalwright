<template><transition name="tembrune-toast"><div v-if="show" class="tembrune-connected"><img src="/vaalwright-mark.png" alt="" /><div><strong>Vaalwright</strong><p>Connected to Path of Exile 2</p></div></div></transition></template>

<script setup lang="ts">
import { shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { Host } from "@/web/background/IPC";
import { AppConfig } from "@/web/Config";

const { t } = useI18n();

const show = shallowRef(false);

Host.onEvent("MAIN->OVERLAY::overlay-attached", () => {
  if (!show.value && AppConfig().showAttachNotification) {
    show.value = true;
    setTimeout(() => {
      show.value = false;
    }, 2500);
  }
});
</script>

<style scoped>.tembrune-connected{position:absolute;bottom:12%;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:15px;padding:16px 24px;color:#e8dfcc;background:#151c1b;border:1px solid #7f654c;box-shadow:0 12px 36px #0008;font:12px 'Segoe UI',sans-serif}.tembrune-connected img{width:36px;height:36px}.tembrune-connected strong{font:22px Georgia,serif}.tembrune-connected p{color:#98aba6;margin-top:5px}.tembrune-toast-enter-active,.tembrune-toast-leave-active{transition:opacity .15s ease}.tembrune-toast-enter-from,.tembrune-toast-leave-to{opacity:0}</style>
