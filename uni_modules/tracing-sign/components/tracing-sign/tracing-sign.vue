<template>
	<view class="tracing-sign-root">
		<tracing-sign-free
			v-if="resolvedMode === 'free'"
			ref="board"
			:submitting="submitting"
			:ink-color="inkColor"
			:stroke-width="strokeWidth || 4.2"
			:empty-toast="emptyToast"
			@confirm="$emit('confirm', $event)"
			@error="$emit('error', $event)"
			@clear="$emit('clear')"
			@cancel="$emit('cancel')"
		/>
		<tracing-sign-single
			v-else-if="resolvedMode === 'single'"
			ref="board"
			:name="name"
			:font-family="fontFamily"
			:review-mode="reviewMode"
			:submitting="submitting"
			:warn-text="warnText"
			:confirm-title="confirmTitle"
			:empty-toast="emptyToast"
			:ink-color="inkColor"
			:stroke-width="strokeWidth || 5.2"
			:show-rare-entry="showRareEntry"
			@confirm="$emit('confirm', $event)"
			@error="$emit('error', $event)"
			@clear="$emit('clear')"
			@cancel="$emit('cancel')"
			@mode-change="$emit('mode-change', $event)"
		/>
		<tracing-sign-landscape
			v-else
			ref="board"
			:name="name"
			:max-chars="maxLandscapeChars"
			:font-family="fontFamily"
			:review-mode="reviewMode"
			:submitting="submitting"
			:warn-text="warnText"
			:confirm-title="confirmTitle"
			:empty-toast="emptyToast"
			:ink-color="inkColor"
			:stroke-width="strokeWidth || 4.8"
			:show-rare-entry="showRareEntry"
			@confirm="$emit('confirm', $event)"
			@error="$emit('error', $event)"
			@clear="$emit('clear')"
			@cancel="$emit('cancel')"
			@mode-change="$emit('mode-change', $event)"
		/>
	</view>
</template>

<script>
	import { LANDSCAPE_SIGN_MAX_CHARS, shouldUseSingleCharSign } from '../../js_sdk/route.js';
	import tracingSignLandscape from '../tracing-sign-landscape/tracing-sign-landscape.vue';
	import tracingSignSingle from '../tracing-sign-single/tracing-sign-single.vue';
	import tracingSignFree from '../tracing-sign-free/tracing-sign-free.vue';

	export default {
		name: 'tracing-sign',
		components: {
			tracingSignLandscape,
			tracingSignSingle,
			tracingSignFree
		},
		props: {
			name: { type: String, default: '' },
			mode: { type: String, default: 'auto' }, // auto | landscape | single | free
			maxLandscapeChars: { type: Number, default: LANDSCAPE_SIGN_MAX_CHARS },
			fontFamily: { type: String, default: '' },
			reviewMode: { type: String, default: 'weak' },
			submitting: { type: Boolean, default: false },
			warnText: { type: String, default: '请完整签名，签名与姓名不一致会审核失败' },
			confirmTitle: { type: String, default: '签名确认提醒' },
			emptyToast: { type: String, default: '请完整签名' },
			inkColor: { type: String, default: '#182230' },
			strokeWidth: { type: Number, default: 0 },
			showRareEntry: { type: Boolean, default: true }
		},
		computed: {
			resolvedMode() {
				if (this.mode === 'landscape' || this.mode === 'single' || this.mode === 'free') {
					return this.mode;
				}
				return shouldUseSingleCharSign(this.name, this.maxLandscapeChars) ? 'single' : 'landscape';
			}
		},
		methods: {
			clear() {
				if (this.$refs.board && typeof this.$refs.board.clear === 'function') {
					this.$refs.board.clear();
				}
			},
			undo() {
				if (this.$refs.board && typeof this.$refs.board.undo === 'function') {
					this.$refs.board.undo();
				}
			},
			finish() {
				if (this.$refs.board && typeof this.$refs.board.finish === 'function') {
					return this.$refs.board.finish();
				}
			},
			redraw() {
				if (this.$refs.board && typeof this.$refs.board.redraw === 'function') {
					this.$refs.board.redraw();
				}
			}
		}
	};
</script>

<style scoped>
	.tracing-sign-root {
		width: 100%;
		height: 100%;
	}
</style>
