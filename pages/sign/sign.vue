<template>
  <view class="page" :style="{ '--tracing-px': '1px' }">
    <view v-if="image" class="result-page">
      <!-- #ifdef H5 -->
      <view class="page-header">
        <button class="back" aria-label="返回" @tap="goBack"><text class="back-arrow"></text></button>
        <text>签名预览</text>
      </view>
      <!-- #endif -->
      <view class="result">
        <!-- #ifndef H5 -->
        <text class="title">签名预览</text>
        <!-- #endif -->
        <view class="paper">
          <image class="signature" :class="{ rotated: mode !== 'free' }" :src="image" mode="aspectFit" />
        </view>
        <button class="primary" @tap="image = ''">重新签名</button>
      </view>
    </view>
    <view v-else-if="ready" class="signing-frame" data-signing-orientation="landscape">
      <!-- #ifdef H5 -->
      <view class="page-header">
        <button class="back" aria-label="返回" @tap="goBack"><text class="back-arrow"></text></button>
        <text>{{ mode === 'free' ? '手写签名' : '描红签名' }}</text>
      </view>
      <!-- #endif -->
      <view class="signing-board">
        <tracing-sign :name="name" :mode="mode" @confirm="onConfirm" @error="onError" />
      </view>
    </view>
  </view>
</template>

<script>
export default {
  data() {
    return { ready: false, name: '', mode: 'auto', image: '' };
  },
  onLoad(query) {
    try {
      this.name = decodeURIComponent(query.name || '');
    } catch (error) {
      this.name = query.name || '';
    }
    this.mode = query.mode === 'free' || !this.name ? 'free' : 'auto';
    this.ready = true;
  },
  methods: {
    goBack() {
      const home = () => uni.reLaunch({ url: '/pages/index/index' });
      if (getCurrentPages().length > 1) uni.navigateBack({ fail: home });
      else home();
    },
    onConfirm({ tempFilePath }) {
      if (tempFilePath) this.image = tempFilePath;
      else this.onError();
    },
    onError(error) {
      uni.showToast({ title: (error && error.message) || '签名生成失败，请重试', icon: 'none' });
    }
  }
};
</script>

<style scoped>
.page { height: 100vh; }
.result-page { width: 100%; }
.result { width: 100%; max-width: 580px; box-sizing: border-box; margin: 0 auto; padding: 40rpx 32rpx; }
.title { font-size: 34rpx; font-weight: 600; }
.paper { height: 54vh; display: flex; align-items: center; justify-content: center; margin: 24rpx 0 32rpx; background: white; border-radius: 20rpx; }
.signature { width: 100%; height: 100%; }
.signature.rotated { width: 48vmin; height: 80vmin; max-height: 480px; transform: rotate(-90deg); }

/* #ifdef H5 */
.page { min-height: 100vh; min-height: 100dvh; }
.signing-frame {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #f6f5f1;
  --signing-board-height: 100%;
  --signing-canvas-max-height: 100%;
}
.signing-board { flex: 1; min-height: 0; }
.page-header {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: calc(44 * var(--tracing-px, 1px));
  font-size: calc(17 * var(--tracing-px, 1px));
  font-weight: 600;
  color: #243750;
}
.back {
  position: absolute;
  top: 0;
  left: 0;
  display: grid;
  place-items: center;
  width: calc(44 * var(--tracing-px, 1px));
  height: 100%;
  padding: 0;
  margin: 0;
  background: transparent;
}
.back::after { border: 0; }
.back-arrow {
  width: calc(10 * var(--tracing-px, 1px));
  height: calc(10 * var(--tracing-px, 1px));
  border: solid currentColor;
  border-width: 0 0 calc(2 * var(--tracing-px, 1px)) calc(2 * var(--tracing-px, 1px));
  transform: rotate(45deg);
}
@media (orientation: portrait) {
  .signing-frame {
    inset: 0 auto auto 100%;
    width: 100vh;
    width: 100dvh;
    height: 100vw;
    transform: rotate(90deg);
    transform-origin: top left;
  }
}
.result { padding: calc(12 * var(--tracing-px, 1px)) calc(16 * var(--tracing-px, 1px)); }
.title { font-size: calc(18 * var(--tracing-px, 1px)); }
.result .primary { height: calc(44 * var(--tracing-px, 1px)); line-height: calc(44 * var(--tracing-px, 1px)); font-size: calc(16 * var(--tracing-px, 1px)); }
.paper {
  height: clamp(calc(70 * var(--tracing-px, 1px)), 48vh, calc(360 * var(--tracing-px, 1px)));
  height: clamp(calc(70 * var(--tracing-px, 1px)), 48dvh, calc(360 * var(--tracing-px, 1px)));
  margin: calc(8 * var(--tracing-px, 1px)) 0 calc(12 * var(--tracing-px, 1px));
  overflow: hidden;
  container-type: size;
}
.signature.rotated { width: 100cqh; height: 100cqw; max-height: none; flex: none; }
/* #endif */
</style>
