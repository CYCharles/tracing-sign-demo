<template>
  <view class="page">
    <view class="card">
      <text class="label">签署人姓名</text>
      <input v-model="name" class="name" placeholder="输入用于描红的姓名" maxlength="48" confirm-type="done" />
      <view class="examples">
        <button v-for="sample in examples" :key="sample" class="sample" @tap="name = sample">{{ sample }}</button>
      </view>
      <text class="hint">三个字以内整名描红，较长的姓名逐字书写后拼合。</text>
      <button class="primary" :disabled="!name.trim()" @tap="openBoard(false)">开始描红</button>
    </view>
    <button class="free" @tap="openBoard(true)">自由手写</button>
  </view>
</template>

<script>
// #ifdef UNI-APP-X
import { countSignatureChars, MAX_SINGLE_CHARS } from '@/uni_modules/tracing-sign';
// #endif
// #ifndef UNI-APP-X
import { countSignatureChars } from '@/uni_modules/tracing-sign/js_sdk/route.js';
import { MAX_SINGLE_CHARS } from '@/uni_modules/tracing-sign/js_sdk/tracing.js';
// #endif

export default {
  data() {
    return { name: '林舟', examples: ['林舟', '欧阳明月'] };
  },
  methods: {
    openBoard(free) {
      const name = this.name.trim();
      if (!free) {
        const length = countSignatureChars(name);
        if (!length || length > MAX_SINGLE_CHARS) {
          uni.showToast({ title: '请输入 1 至 ' + MAX_SINGLE_CHARS + ' 个有效字符', icon: 'none' });
          return;
        }
      }
      uni.navigateTo({ url: '/pages/sign/sign' + (free ? '?mode=free' : '?name=' + encodeURIComponent(name)) });
    }
  }
};
</script>

<style scoped>
.page { width: 100%; max-width: 580px; box-sizing: border-box; margin: 0 auto; padding: 48rpx 32rpx; }
.card { background: #fff; padding: 40rpx 32rpx 32rpx; border-radius: 24rpx; }
.label { font-size: 30rpx; font-weight: 600; }
.name { height: 110rpx; font-size: 44rpx; border-bottom: 2rpx solid #a2b3a9; }
.examples { display: flex; margin: 24rpx 0 48rpx; }
.sample { margin: 0 14rpx 0 0; padding: 0 22rpx; background: #edf2ee; color: #305649; font-size: 26rpx; border-radius: 28rpx; }
.hint { display: block; font-size: 26rpx; line-height: 1.6; color: #596c62; margin-bottom: 24rpx; }
.free { background: transparent; color: #23574b; font-size: 30rpx; margin-top: 20rpx; }
</style>
