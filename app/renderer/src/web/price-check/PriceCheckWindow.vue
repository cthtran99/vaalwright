<template>
  <div
    style="top: 0; left: 0; height: 100%; width: 100%; position: absolute"
    class="pointer-events-none flex h-full grow"
    :class="{
      'flex-row': clickPosition === 'stash',
      'flex-row-reverse': clickPosition === 'inventory',
    }"
  >
    <div
      v-if="!isBrowserShown"
      class="layout-column shrink-0"
      style="width: var(--game-panel)"
    ></div>
    <div
      id="price-window"
      class="layout-column pointer-events-auto shrink-0 text-gray-200"
      style="width: 28.75rem"
    >
      <AppTitleBar
        @close="closePriceCheck"
        @click="openLeagueSelection"
        :title="title"
      >
        <ui-popover
          v-if="stableOrbCost && xchgRateCurrency?.id"
          trigger="click"
          boundary="#price-window"
        >
          <template #target>
            <button>
              <i class="fas fa-exchange-alt" /> {{ stableOrbCost }}
            </button>
          </template>
          <template #content>
            <item-quick-price
              class="text-base"
              :price="{
                min: stableOrbCost,
                max: stableOrbCost,
                currency: xchgRateCurrency.id,
              }"
              item-img="/images/divine.png"
            />
            <div v-for="i in 9" :key="i">
              <div class="pl-1">
                {{ i / 10 }} div ⇒ {{ Math.round((stableOrbCost * i) / 10) }}
                {{ xchgRateCurrency.abbrev }}
              </div>
            </div>
          </template>
        </ui-popover>
        <i v-else-if="xchgRateLoading()" class="fas fa-dna fa-spin px-2" />
        <div v-else class="w-8" />
      </AppTitleBar>
      <div class="layout-column min-h-0 grow bg-gray-800">
        <background-info />
        <check-position-circle
          v-if="showCheckPos"
          :position="checkPosition"
          style="z-index: -1"
        />
        <template v-if="item?.isErr()">
          <ui-error-box class="m-4">
            <template #name>{{ t(item.error.name) }}</template>
            <template #actions
              ><reload-trade-data
                :item-text="item.error.rawText"
                :pos="checkPosition"
            /></template>
            <p>
              {{
                item.error.format
                  ? t(item.error.message, item.error.format)
                  : t(item.error.message)
              }}
            </p>
          </ui-error-box>
          <pre class="m-4 overflow-x-hidden rounded bg-gray-900 p-2">{{
            item.error.rawText
          }}</pre>
        </template>
        <template v-else-if="item?.isOk()">
          <div class="craft-actions">
            <button class="plan-crafting" @click="planCrafting" title="Use this item in the crafting calculator">Plan crafting ↗</button>
            <button @click="tradeLogin">Sign in to trade</button>
          </div>
          <p v-if="tradeAuth" class="trade-auth" role="status">{{ tradeAuth }}</p>
          <div class="tembrune-quote-item"><GameIcon :name="item.value.info.refName" :src="item.value.info.icon" /><div><strong>{{ item.value.rarity==='Rare'?item.value.rawText.split(/\r?\n/)[2]:item.value.info.name }}</strong><span>{{ item.value.info.unique?.base??item.value.info.refName }} · {{ item.value.rarity }}<template v-if="item.value.itemLevel"> · level {{ item.value.itemLevel }}</template></span></div></div>
          <unidentified-resolver
            :item="item.value"
            @identify="handleIdentification($event)"
          />
          <checked-item
            v-if="isLeagueSelected"
            :item="item.value"
            :advanced-check="advancedCheck"
          />
        </template>
        <div v-if="isBrowserShown" class="truncate bg-gray-900 px-6 py-2">
          <i18n-t keypath="app.toggle_browser_hint" tag="div">
            <span class="rounded bg-gray-400 px-1 text-gray-900">{{
              overlayKey
            }}</span>
          </i18n-t>
        </div>
      </div>
    </div>
    <webview
      v-if="isBrowserShown"
      ref="iframeEl"
      class="pointer-events-auto flex-1"
      width="100%"
      height="100%"
    />
    <div v-else class="layout-column min-w-0 flex-1">
      <div
        class="flex"
        :class="{
          'flex-row': clickPosition === 'stash',
          'flex-row-reverse': clickPosition === 'inventory',
        }"
      >
        <related-items
          v-if="item?.isOk()"
          class="pointer-events-auto"
          :item="item.value"
          :click-position="clickPosition"
        />
        <rate-limiter-state class="pointer-events-auto" />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import {
  defineComponent,
  inject,
  PropType,
  shallowRef,
  watch,
  computed,
  nextTick,
  provide,
  ref,
} from "vue";
import { Result, ok, err } from "neverthrow";
import { useI18n } from "vue-i18n";
import UiErrorBox from "@/web/ui/UiErrorBox.vue";
import UiPopover from "@/web/ui/Popover.vue";
import CheckedItem from "./CheckedItem.vue";
import GameIcon from "../crafting/GameIcon.vue";
import BackgroundInfo from "./BackgroundInfo.vue";
import { MainProcess, Host } from "@/web/background/IPC";
import { usePoeninja } from "../background/Prices";
import { useLeagues } from "@/web/background/Leagues";
import { AppConfig } from "@/web/Config";
import { ItemCategory, ItemRarity, parseClipboard, ParsedItem } from "@/parser";
import RelatedItems from "./related-items/RelatedItems.vue";
import RateLimiterState from "./trade/RateLimiterState.vue";
import UnidentifiedResolver from "./unidentified-resolver/UnidentifiedResolver.vue";
import CheckPositionCircle from "./CheckPositionCircle.vue";
import AppTitleBar from "@/web/ui/AppTitlebar.vue";
import ItemQuickPrice from "@/web/ui/ItemQuickPrice.vue";
import {
  PriceCheckWidget,
  WidgetManager,
  WidgetSpec,
} from "../overlay/interfaces";
import { loadUltraLateItems } from "@/assets/data";
import ReloadTradeData from "./fallback/ReloadTradeData.vue";

type ParseError = {
  name: string;
  message: string;
  rawText: ParsedItem["rawText"];
  format?: string[];
};

export default defineComponent({
  widget: {
    type: "price-check",
    instances: "single",
    initInstance: (): PriceCheckWidget => {
      return {
        wmId: 0,
        wmType: "price-check",
        wmTitle: "",
        wmWants: "hide",
        wmZorder: "exclusive",
        wmFlags: ["hide-on-blur", "menu::skip"],
        showRateLimitState: false,
        apiLatencySeconds: 2,
        collapseListings: "api",
        smartInitialSearch: true,
        lockedInitialSearch: true,
        activateStockFilter: false,
        builtinBrowser: false,
        hotkey: null,
        hotkeyHold: "Ctrl",
        hotkeyLocked: "Ctrl + D",
        showSeller: false,
        searchStatRange: 10,
        showCursor: true,
        requestPricePrediction: false,
        // New Settings EE2
        defaultAllSelected: false,
        itemHoverTooltip: "keybind",
        alwaysShowTier: false,
        coreCurrency: "exalted",
        currencyVolume: "both",
        initialDelay: 48,
        defaultCurrency: null,
        listingType: "securable",
        savedAugments: {},
        showItemCheck: true,
        bulkApi: false,
        bulkApiHintShow: 10,
      };
    },
  } satisfies WidgetSpec,
  components: {
    AppTitleBar,
    CheckedItem,
    GameIcon,
    UnidentifiedResolver,
    BackgroundInfo,
    RelatedItems,
    RateLimiterState,
    CheckPositionCircle,
    ItemQuickPrice,
    UiErrorBox,
    UiPopover,
    ReloadTradeData,
  },
  props: {
    config: {
      type: Object as PropType<PriceCheckWidget>,
      required: true,
    },
  },
  setup(props) {
    const leagueId = computed(() => AppConfig().leagueId);

    watch(
      () => leagueId.value,
      () => {
        // still need this for when leagueId changes
        loadUltraLateItems();
      },
      { immediate: true },
    );

    const wm = inject<WidgetManager>("wm")!;
    const {
      xchgRate,
      xchgRateCurrency,
      initialLoading: xchgRateLoading,
      queuePricesFetch,
    } = usePoeninja();

    nextTick(() => {
      props.config.wmWants = "hide";
      props.config.wmFlags = ["hide-on-blur", "menu::skip"];
    });

    const item = ref<null | Result<ParsedItem, ParseError>>(null);
    const tradeAuth = ref('');
    MainProcess.onEvent('MAIN->CLIENT::workbench-auth', e => { tradeAuth.value=e.message; });
    async function tradeLogin() {
      tradeAuth.value='Opening trade sign-in…';
      try {const response=await fetch('/workbench/login',{method:'POST'});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not open sign-in.');}
      catch(e){tradeAuth.value=(e as Error).message;}
    }
    function planCrafting() {
      if(!item.value?.isOk())return;
      MainProcess.sendEvent({name:'CLIENT->MAIN::plan-item',payload:{clipboard:item.value.value.rawText}});
      wm.hide(props.config.wmId);
    }
    const advancedCheck = shallowRef(false);
    const checkPosition = shallowRef({ x: 1, y: 1 });

    MainProcess.onEvent("MAIN->CLIENT::item-text", (e) => {
      if (e.target !== "price-check" || new URLSearchParams(location.search).has('workbench')) return;
      performance.mark("price-check-event");

      if (Host.isElectron && !e.focusOverlay) {
        // everything in CSS pixels
        const width = 28.75 * AppConfig().fontSize;
        const screenX =
          e.position.x - window.screenX > window.innerWidth / 2
            ? window.screenX +
              window.innerWidth -
              wm.poePanelWidth.value -
              width
            : window.screenX + wm.poePanelWidth.value;
        MainProcess.sendEvent({
          name: "OVERLAY->MAIN::track-area",
          payload: {
            holdKey: props.config.hotkeyHold,
            closeThreshold: 2.5 * AppConfig().fontSize,
            from: e.position,
            area: {
              x: screenX,
              y: window.screenY,
              width,
              height: window.innerHeight,
            },
            dpr: window.devicePixelRatio,
          },
        });
      }
      closeBrowser();
      wm.show(props.config.wmId);
      checkPosition.value = e.position;
      advancedCheck.value = e.focusOverlay;
      performance.mark("price-check-start-handling-item");
      item.value = handleItemPaste({
        clipboard: e.clipboard,
        item: e.item as ParsedItem,
      });

      if (item.value.isOk()) {
        queuePricesFetch();
      }
      performance.mark("price-check-event-end");
    });

    function handleItemPaste(e: { clipboard: string; item: ParsedItem }) {
      const newItem = (e.item ? ok(e.item) : parseClipboard(e.clipboard))
        .andThen((item) =>
          (item.category === ItemCategory.HeistContract &&
            item.rarity !== ItemRarity.Unique) ||
          (item.category === ItemCategory.Sentinel &&
            item.rarity !== ItemRarity.Unique)
            ? err("item.unknown")
            : ok(item),
        )
        .mapErr((err) => {
          if (err.startsWith("item.wrong_language")) {
            const [errName, gameLang, eeLang] = err.split("|");
            return {
              name: `${errName}`,
              message: `${errName}_help`,
              rawText: e.clipboard,
              format: [gameLang, eeLang],
            };
          }

          return {
            name: `${err}`,
            message: `${err}_help`,
            rawText: e.clipboard,
          };
        });
      performance.mark("price-check-parse-end");
      return newItem;
    }

    function handleIdentification(identified: ParsedItem) {
      item.value = ok(identified);
    }

    MainProcess.onEvent("MAIN->OVERLAY::hide-exclusive-widget", () => {
      wm.hide(props.config.wmId);
    });

    watch(
      () => props.config.wmWants,
      (state) => {
        if (state === "hide") {
          closeBrowser();
        }
      },
    );

    const leagues = useLeagues();
    const title = computed(
      () => leagues.selectedId.value || "Vaalwright",
    );
    const stableOrbCost = computed(() =>
      xchgRate.value ? Math.round(xchgRate.value) : null,
    );
    const isBrowserShown = computed(() =>
      props.config.wmFlags.includes("has-browser"),
    );
    const overlayKey = computed(() => AppConfig().overlayKey);
    const showCheckPos = computed(
      () => wm.active.value && props.config.showCursor,
    );
    const isLeagueSelected = computed(() => Boolean(leagues.selectedId.value));
    const clickPosition = computed(() => {
      if (isBrowserShown.value) {
        return "inventory";
      } else {
        return checkPosition.value.x > window.screenX + window.innerWidth / 2
          ? "inventory"
          : "stash";
        // or {chat, vendor, center of screen}
      }
    });

    watch(isBrowserShown, (isShown) => {
      if (isShown) {
        wm.setFlag(props.config.wmId, "hide-on-blur", false);
        wm.setFlag(props.config.wmId, "invisible-on-blur", true);
      } else {
        wm.setFlag(props.config.wmId, "invisible-on-blur", false);
        wm.setFlag(props.config.wmId, "hide-on-blur", true);
      }
    });

    function closePriceCheck() {
      if (AppConfig().overlayAlwaysClose) {
        Host.sendEvent({
          name: "OVERLAY->MAIN::focus-game",
          payload: undefined,
        });
      } else if (isBrowserShown.value || !Host.isElectron) {
        wm.hide(props.config.wmId);
      } else {
        Host.sendEvent({
          name: "OVERLAY->MAIN::focus-game",
          payload: undefined,
        });
      }
    }

    function openLeagueSelection() {
      const settings = wm.widgets.value.find((w) => w.wmType === "settings")!;
      wm.setFlag(settings.wmId, `settings::widget=${props.config.wmId}`, true);
      wm.show(settings.wmId);
    }

    const iframeEl = shallowRef<HTMLIFrameElement | null>(null);

    function showBrowser(url: string) {
      wm.setFlag(props.config.wmId, "has-browser", true);
      nextTick(() => {
        iframeEl.value!.src = url;
      });
    }

    function closeBrowser() {
      wm.setFlag(props.config.wmId, "has-browser", false);
    }

    provide<(url: string) => void>("builtin-browser", showBrowser);

    const { t } = useI18n();

    return {
      t,
      clickPosition,
      isBrowserShown,
      iframeEl,
      closePriceCheck,
      title,
      stableOrbCost,
      xchgRateCurrency,
      xchgRateLoading,
      showCheckPos,
      checkPosition,
      item,
      advancedCheck,
      handleIdentification,
      overlayKey,
      isLeagueSelected,
      openLeagueSelection,
      planCrafting,
      tradeLogin,
      tradeAuth,
    };
  },
});
</script>
<style scoped>
#price-window{color:#c7bca6;border-inline:1px solid #655134}#price-window :deep(.bg-gray-800){background-color:#151410}#price-window :deep(.bg-gray-900){background-color:#080807}#price-window :deep(.bg-gray-700){background-color:#29251c}#price-window :deep(.bg-gray-600){background-color:#3a3224}#price-window :deep(.bg-gray-500){background-color:#53462f}#price-window :deep(.text-gray-200){color:#c7bca6}#price-window :deep(.text-gray-300){color:#b9ac90}#price-window :deep(.text-gray-400){color:#a49370}#price-window :deep(.text-gray-500){color:#8d7d5d}#price-window :deep(.border-gray-600),#price-window :deep(.border-gray-700){border-color:#51442e}#price-window :deep(.rounded){border-radius:1px}#price-window :deep(button:focus-visible){outline:2px solid #c6ab70;outline-offset:2px}
.craft-actions{display:flex;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid #655134;background:#15130f;font:12px Fontin,serif}.craft-actions button{padding:6px 10px;min-height:30px;border:1px solid #77603a;border-radius:0;background:linear-gradient(#30271c,#191610);color:#c7b58c}.craft-actions .plan-crafting{background:linear-gradient(#524028,#2e2518);border-color:#ac8b4e;color:#e9d4a1}.craft-actions button:last-child{margin-left:auto}.craft-actions button:focus-visible{outline:2px solid #c6ab70;outline-offset:2px}.trade-auth{font:12px Fontin,serif;padding:9px 14px;color:#c7b58c;background:#241e13;line-height:1.6}
</style>
