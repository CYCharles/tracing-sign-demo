<template>
	<view class="free-sign-page" :class="{ 'free-sign-page--web': isWeb }" :style="isWeb ? { '--tracing-px': '1px' } : { height: (windowHeight ? windowHeight - 40 : 620) + 'px' }">
		<!-- #ifdef H5 -->
		<view ref="webCanvasHost" class="free-sign-canvas web-canvas-host"></view>
		<!-- #endif -->
		<!-- #ifdef MP-WEIXIN -->
		<canvas
			type="2d"
			id="mycanvas"
			:disable-scroll="true"
			@touchstart="touchstart"
			@touchmove="touchmove"
			@touchend="touchend"
			@touchcancel="touchend"
			@mousedown="mousedown"
			@mousemove="mousemove"
			@mouseup="mouseup"
			@mouseleave="mouseup"
			class="free-sign-canvas"
		></canvas>
		<!-- #endif -->
		<!-- #ifndef MP-WEIXIN -->
		<!-- #ifndef H5 -->
		<canvas
			canvas-id="mycanvas"
			id="mycanvas"
			:disable-scroll="true"
			@touchstart="touchstart"
			@touchmove="touchmove"
			@touchend="touchend"
			@touchcancel="touchend"
			@mousedown="mousedown"
			@mousemove="mousemove"
			@mouseup="mouseup"
			@mouseleave="mouseup"
			class="free-sign-canvas"
		></canvas>
		<!-- #endif -->
		<!-- #endif -->

		<view class="free-sign-footer">
			<view class="free-sign-btn free-sign-btn--ghost" @click="clear">重 写</view>
			<view class="free-sign-btn free-sign-btn--primary" :class="{ 'free-sign-btn--disabled': isBusy }" @click="finish">
				{{ isBusy ? '提交中' : '提 交' }}
			</view>
		</view>
	</view>
</template>

<script>
	// #ifdef H5
	import { drawSignatureStroke } from '../../js_sdk/tracing.js';
	import { getWebCanvasPoint, mountWebCanvas } from '../../js_sdk/web-canvas.js';
	// #endif
	let isWeb = false;
	// #ifdef H5
	isWeb = true;
	// #endif

	const MIN_POINT_DIST_SQ = 16;
	const DRAW_BATCH_MS = 16;

	export default {
		name: 'tracing-sign-free',
		props: {
			submitting: { type: Boolean, default: false },
			inkColor: { type: String, default: '#182230' },
			strokeWidth: { type: Number, default: 4.2 },
			emptyToast: { type: String, default: '请先完成签名' }
		},
		data() {
			return {
				isWeb,
				windowWidth: 0,
				windowHeight: 0,
				hasStrokes: false,
				exporting: false
			};
		},
		computed: {
			isBusy() {
				return !!(this.submitting || this.exporting);
			}
		},
		created() {
			this.ensureRuntimeState();
			if (this.isWeb) return;
			const getWin =
				(typeof uni !== 'undefined' && typeof uni.getWindowInfo === 'function' && (() => uni.getWindowInfo())) ||
				(typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function' && (() => wx.getWindowInfo())) ||
				null;
			if (getWin) {
				try {
					const win = getWin();
					if (win && win.windowWidth) {
						this.applyMetrics(win);
						return;
					}
				} catch (e) {}
			}
			if (typeof uni !== 'undefined' && typeof uni.getSystemInfoSync === 'function') {
				try {
					const res = uni.getSystemInfoSync();
					if (res && res.windowWidth) {
						this.applyMetrics(res);
						return;
					}
				} catch (e) {}
			}
			if (typeof uni !== 'undefined' && typeof uni.getSystemInfo === 'function') {
				uni.getSystemInfo({
					success: (res) => this.applyMetrics(res)
				});
			}
		},
		mounted() {
			if (typeof this.$nextTick === 'function') {
				this.$nextTick(() => this.initCanvas());
			} else {
				this.initCanvas();
			}
		},
		beforeDestroy() {
			this.cleanup();
		},
		beforeUnmount() {
			this.cleanup();
		},
		methods: {
			cleanup() {
				this._unmounted = true;
				this.cancelDrawBatch();
				// #ifdef H5
				if (this._stopWebCanvas) this._stopWebCanvas();
				// #endif
				this._canvasNode = null;
				this._ctx = null;
				this._canvasRect = null;
			},

			ensureRuntimeState() {
				if (!this._strokes) this._strokes = [];
				if (this._activeStroke === undefined) this._activeStroke = null;
				if (this._lastFlushedIndex === undefined) this._lastFlushedIndex = 0;
				if (this._lastDrawAt === undefined) this._lastDrawAt = 0;
				if (this._drawTimer === undefined) this._drawTimer = null;
				if (this._inFlightGuard === undefined) this._inFlightGuard = null;
				if (this._drawingInFlight === undefined) this._drawingInFlight = false;
				if (this._hasUnflushedPoints === undefined) this._hasUnflushedPoints = false;
				if (this._inkReady === undefined) this._inkReady = false;
				if (this._isCanvas2D === undefined) this._isCanvas2D = false;
				if (this._canvasNode === undefined) this._canvasNode = null;
				if (this._canvasRect === undefined) this._canvasRect = null;
				if (this._canvasWidth === undefined) this._canvasWidth = 0;
				if (this._canvasHeight === undefined) this._canvasHeight = 0;
				if (this._pixelRatio === undefined) this._pixelRatio = 2;
			},

			shouldUseCanvas2D() {
				let prefer = false;
				// #ifdef MP-WEIXIN
				prefer = true;
				// #endif
				return prefer && typeof uni !== 'undefined' && typeof uni.createSelectorQuery === 'function';
			},

			applyMetrics(res) {
				if (!res) return;
				this.ensureRuntimeState();
				this.windowWidth = res.windowWidth || 375;
				this.windowHeight = res.windowHeight || 667;
				const dpr = Number(res.pixelRatio) || 2;
				this._pixelRatio = dpr < 1 ? 1 : dpr > 2 ? 2 : dpr;
			},

			cancelDrawBatch() {
				if (this._drawTimer) {
					clearTimeout(this._drawTimer);
					this._drawTimer = null;
				}
				if (this._inFlightGuard) {
					clearTimeout(this._inFlightGuard);
					this._inFlightGuard = null;
				}
				this._drawingInFlight = false;
				this._hasUnflushedPoints = false;
			},

			applyInkStyle(ctx) {
				if (!ctx) return;
				const color = this.inkColor || '#182230';
				if (typeof ctx.setStrokeStyle === 'function') ctx.setStrokeStyle(color);
				else ctx.strokeStyle = color;
				if (typeof ctx.setFillStyle === 'function') ctx.setFillStyle(color);
				else ctx.fillStyle = color;
				if (typeof ctx.setLineWidth === 'function') ctx.setLineWidth(this.strokeWidth);
				else ctx.lineWidth = this.strokeWidth;
				if (typeof ctx.setLineCap === 'function') ctx.setLineCap('round');
				else ctx.lineCap = 'round';
				if (typeof ctx.setLineJoin === 'function') ctx.setLineJoin('round');
				else ctx.lineJoin = 'round';
				this._inkReady = true;
			},

			paintBackground() {
				const ctx = this._ctx;
				if (!ctx) return;
				const w = this._canvasWidth || this.windowWidth || 375;
				const h = this._canvasHeight || Math.max(200, (this.windowHeight || 667) - 40);
				if (this._isCanvas2D && this._canvasNode) {
					const dpr = this._pixelRatio || 2;
					const targetW = Math.round(w * dpr);
					const targetH = Math.round(h * dpr);
					const resized = this._canvasNode.width !== targetW || this._canvasNode.height !== targetH;
					if (resized) {
						this._canvasNode.width = targetW;
						this._canvasNode.height = targetH;
					}
					if (typeof ctx.setTransform === 'function') {
						ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					} else if (resized && typeof ctx.scale === 'function') {
						ctx.scale(dpr, dpr);
					}
				}
				if (typeof ctx.setFillStyle === 'function') ctx.setFillStyle('#ffffff');
				else ctx.fillStyle = '#ffffff';
				if (typeof ctx.fillRect === 'function') ctx.fillRect(0, 0, w, h);
				this.applyInkStyle(ctx);
				if (!this._isCanvas2D && typeof ctx.draw === 'function') {
					ctx.draw(false);
				}
			},

			measureLegacyCanvasRect() {
				if (typeof uni === 'undefined' || typeof uni.createSelectorQuery !== 'function') return;
				try {
					const query = uni.createSelectorQuery();
					if (!query || typeof query.select !== 'function') return;
					const scoped = typeof query.in === 'function' ? query.in(this) : query;
					const target = scoped.select('#mycanvas');
					if (!target) return;
					const rectQuery =
						typeof target.boundingClientRect === 'function'
							? target.boundingClientRect()
							: typeof target.fields === 'function'
							? target.fields({ size: true, rect: true })
							: null;
					if (!rectQuery || typeof rectQuery.exec !== 'function') return;
					rectQuery.exec((res) => {
						if (this._unmounted) return;
						const info = Array.isArray(res) ? res[0] : res;
						if (!info) return;
						if (Number(info.width) > 0) this._canvasWidth = Math.round(Number(info.width));
						if (Number(info.height) > 0) this._canvasHeight = Math.round(Number(info.height));
						this._canvasRect = {
							left: Number(info.left) || 0,
							top: Number(info.top) || 0,
							width: this._canvasWidth || this.windowWidth || 375,
							height: this._canvasHeight || Math.max(200, (this.windowHeight || 667) - 40)
						};
					});
				} catch (e) {}
			},

			initCanvas(retried = false) {
				this.ensureRuntimeState();
				if (this._unmounted) return;
				// #ifdef H5
				if (!this._canvasNode) this._stopWebCanvas = mountWebCanvas(this, this.$refs.webCanvasHost);
				return;
				// #endif
				// #ifndef H5
				if (this._isCanvas2D && this._ctx) {
					this.paintBackground();
					return;
				}
				if (this.shouldUseCanvas2D()) {
					const query = uni.createSelectorQuery();
					const scoped = typeof query.in === 'function' ? query.in(this) : query;
					scoped
						.select('#mycanvas')
						.fields({ node: true, size: true, rect: true })
						.exec((res) => {
							if (this._unmounted) return;
							const info = Array.isArray(res) ? res[0] : res;
							const node = info && info.node;
							const ctx = node && typeof node.getContext === 'function' ? node.getContext('2d') : null;
							if (node && ctx) {
								this._canvasNode = node;
								this._ctx = ctx;
								this._isCanvas2D = true;
								this._canvasWidth = Math.round(Number(info.width) || this.windowWidth || 375);
								this._canvasHeight = Math.round(Number(info.height) || Math.max(200, (this.windowHeight || 667) - 40));
								this._canvasRect = {
									left: Number(info.left) || 0,
									top: Number(info.top) || 0,
									width: this._canvasWidth,
									height: this._canvasHeight
								};
								this.paintBackground();
								return;
							}
							if (!retried && typeof setTimeout === 'function') {
								setTimeout(() => this.initCanvas(true), 50);
								return;
							}
							this._isCanvas2D = false;
							if (typeof uni !== 'undefined' && typeof uni.createCanvasContext === 'function') {
								this._ctx = uni.createCanvasContext('mycanvas', this);
								this.paintBackground();
							}
							this.measureLegacyCanvasRect();
						});
					return;
				}
				this._isCanvas2D = false;
				if (typeof uni !== 'undefined' && typeof uni.createCanvasContext === 'function') {
					this._ctx = uni.createCanvasContext('mycanvas', this);
					this.paintBackground();
				}
				this.measureLegacyCanvasRect();
				// #endif
			},

			// #ifdef H5
			resizeWebCanvas() {
				if (this._unmounted || !this._canvasNode) return;
				const width = this._canvasNode.clientWidth;
				const height = this._canvasNode.clientHeight;
				if (!width || !height) return;
				const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
				const oldWidth = this._canvasWidth;
				const oldHeight = this._canvasHeight;
				if (width === oldWidth && height === oldHeight && dpr === this._pixelRatio) return;
				if (this._activeStroke) this.touchend();
				const scale = oldWidth && oldHeight ? Math.min(width / oldWidth, height / oldHeight) : 1;
				for (const stroke of this._strokes) {
					for (const point of stroke.points) {
						point.x = width / 2 + (point.x - oldWidth / 2) * scale;
						point.y = height / 2 + (point.y - oldHeight / 2) * scale;
					}
				}
				this._canvasWidth = width;
				this._canvasHeight = height;
				this._pixelRatio = dpr;
				this.redraw();
			},
			// #endif

			redraw() {
				this.paintBackground();
				// #ifdef H5
				if (!this._ctx) return;
				for (const stroke of this._strokes) drawSignatureStroke(this._ctx, stroke, this.strokeWidth);
				// #endif
			},

			getTouchPoint(e) {
				// #ifdef H5
				if (this._canvasNode) return getWebCanvasPoint(this._canvasNode, e, this._canvasWidth, this._canvasHeight);
				// #endif
				const touch = (e && e.changedTouches && e.changedTouches[0]) || (e && e.touches && e.touches[0]) || e;
				if (!touch) return null;
				const cx = touch.clientX != null ? touch.clientX : touch.pageX;
				const cy = touch.clientY != null ? touch.clientY : touch.pageY;
				if (this._isCanvas2D && this._canvasRect && typeof cx === 'number' && typeof cy === 'number') {
					return {
						x: cx - (Number(this._canvasRect.left) || 0),
						y: cy - (Number(this._canvasRect.top) || 0)
					};
				}
				if (typeof touch.x === 'number' && typeof touch.y === 'number') {
					return { x: touch.x, y: touch.y };
				}
				if (cx != null && cy != null) {
					const rect = this._canvasRect || { left: 0, top: 0 };
					return {
						x: (Number(cx) || 0) - (Number(rect.left) || 0),
						y: (Number(cy) || 0) - (Number(rect.top) || 0)
					};
				}
				return null;
			},

			flushActiveStroke(isFinal = false) {
				if (this._drawTimer) {
					clearTimeout(this._drawTimer);
					this._drawTimer = null;
				}
				const stroke = this._activeStroke;
				const ctx = this._ctx;
				if (!stroke || !ctx || typeof ctx.stroke !== 'function') return;

				const pts = stroke.points;
				const len = pts.length;
				const startIdx = this._lastFlushedIndex || 0;
				if (len < 2 || (!isFinal && startIdx >= len - 1)) return;

				if (!this._inkReady) this.applyInkStyle(ctx);

				ctx.beginPath();
				let started = false;
				const endIdx = len - 1;
				for (let i = Math.max(1, startIdx + 1); i <= endIdx; i++) {
					const p0 = pts[i - 1];
					const p1 = pts[i];
					const pPrev = i >= 2 ? pts[i - 2] : p0;
					const mid1X = (pPrev.x + p0.x) / 2;
					const mid1Y = (pPrev.y + p0.y) / 2;
					const mid2X = (p0.x + p1.x) / 2;
					const mid2Y = (p0.y + p1.y) / 2;

					if (!started) {
						ctx.moveTo(i === 1 ? p0.x : mid1X, i === 1 ? p0.y : mid1Y);
						started = true;
					}
					if (i === 1) {
						ctx.lineTo(mid2X, mid2Y);
					} else {
						ctx.quadraticCurveTo(p0.x, p0.y, mid2X, mid2Y);
					}
				}

				if (isFinal) {
					const before = pts[len - 2];
					const last = pts[len - 1];
					if (!started) {
						ctx.moveTo((before.x + last.x) / 2, (before.y + last.y) / 2);
						started = true;
					}
					ctx.lineTo(last.x, last.y);
				}

				this._lastFlushedIndex = endIdx;
				this._lastDrawAt = Date.now();
				this._hasUnflushedPoints = false;

				if (!started) return;
				ctx.stroke();

				if (this._isCanvas2D || typeof ctx.draw !== 'function') {
					if (this._inFlightGuard) {
						clearTimeout(this._inFlightGuard);
						this._inFlightGuard = null;
					}
					this._drawingInFlight = false;
					return;
				}

				if (isFinal) {
					if (this._inFlightGuard) {
						clearTimeout(this._inFlightGuard);
						this._inFlightGuard = null;
					}
					this._drawingInFlight = false;
					ctx.draw(true);
					return;
				}

				this._drawingInFlight = true;
				if (this._inFlightGuard) {
					clearTimeout(this._inFlightGuard);
					this._inFlightGuard = null;
				}
				ctx.draw(true, () => {
					if (this._inFlightGuard) {
						clearTimeout(this._inFlightGuard);
						this._inFlightGuard = null;
					}
					this._drawingInFlight = false;
					if (this._hasUnflushedPoints && this._activeStroke) {
						this.flushActiveStroke(false);
					}
				});
				if (this._drawingInFlight) {
					this._inFlightGuard = setTimeout(() => {
						this._inFlightGuard = null;
						if (this._drawingInFlight) {
							this._drawingInFlight = false;
							if (this._hasUnflushedPoints && this._activeStroke) {
								this.flushActiveStroke(false);
							}
						}
					}, 48);
				}
			},

			touchstart(e) {
				if (this.isBusy) return;
				if (e && (e.touches || e.changedTouches)) {
					this._lastTouchAt = Date.now();
				}
				this.ensureRuntimeState();
				this.cancelDrawBatch();
				if (!this._ctx) this.initCanvas();
				const pt = this.getTouchPoint(e);
				if (!pt) return;

				const stroke = { points: [pt] };
				this._activeStroke = stroke;
				this._strokes.push(stroke);
				this._lastFlushedIndex = 0;
				this._lastDrawAt = Date.now();

				const ctx = this._ctx;
				if (ctx && typeof ctx.arc === 'function') {
					if (!this._inkReady) this.applyInkStyle(ctx);
					ctx.beginPath();
					ctx.arc(pt.x, pt.y, this.strokeWidth / 2, 0, Math.PI * 2);
					ctx.fill();
					if (!this._isCanvas2D && typeof ctx.draw === 'function') {
						ctx.draw(true);
					}
				}
			},

			touchmove(e) {
				if (this.isBusy || !this._activeStroke) return;
				const pt = this.getTouchPoint(e);
				if (!pt) return;

				const pts = this._activeStroke.points;
				const prev = pts[pts.length - 1];
				const dx = pt.x - prev.x;
				const dy = pt.y - prev.y;
				if (dx * dx + dy * dy < MIN_POINT_DIST_SQ) return;

				pts.push(pt);
				this._hasUnflushedPoints = true;
				if (this._drawingInFlight) return;

				const elapsed = Date.now() - this._lastDrawAt;
				if (elapsed >= DRAW_BATCH_MS) {
					this.flushActiveStroke(false);
				} else if (!this._drawTimer) {
					this._drawTimer = setTimeout(() => {
						this._drawTimer = null;
						if (!this._drawingInFlight) this.flushActiveStroke(false);
					}, DRAW_BATCH_MS - elapsed);
				}
			},

			touchend() {
				this._mouseActive = false;
				if (this._activeStroke) {
					this.flushActiveStroke(true);
				}
				this._activeStroke = null;
				if (!this.hasStrokes && this._strokes && this._strokes.length > 0) {
					this.hasStrokes = true;
				}
			},

			mousedown(e) {
				if (this._lastTouchAt && Date.now() - this._lastTouchAt < 800) return;
				this._mouseActive = true;
				this.touchstart(e);
			},

			mousemove(e) {
				if (!this._mouseActive) return;
				this.touchmove(e);
			},

			mouseup() {
				if (!this._mouseActive) return;
				this.touchend();
			},

			clear() {
				if (this.isBusy) return;
				this.ensureRuntimeState();
				this.cancelDrawBatch();
				this._strokes = [];
				this._activeStroke = null;
				this.hasStrokes = false;
				if (this.isWeb) this.redraw();
				else this.initCanvas();
				this.$emit('clear');
				this.$emit('cancel');
			},

			finish() {
				if (this.isBusy) return;
				this.ensureRuntimeState();
				if (!this.hasStrokes || !this._strokes.length) {
					uni.showToast({ title: this.emptyToast || '请先完成签名', icon: 'none' });
					return;
				}
				this.exporting = true;
				const w = this._canvasWidth || this.windowWidth || 375;
				const h = this._canvasHeight || Math.max(200, (this.windowHeight || 667) - 40);
				const dpr = this._pixelRatio || 2;
				const exportParams = {
					x: 0,
					y: 0,
					width: w,
					height: h,
					destWidth: Math.round(w * dpr),
					destHeight: Math.round(h * dpr),
					fileType: 'png',
					success: (res) => {
						const filePath = (res && (res.tempFilePath || res.apFilePath)) || '';
						this.exporting = false;
						this.$emit('confirm', {
							tempFilePath: filePath,
							width: w,
							height: h,
							dpr,
							mode: 'free',
							forced: false,
							name: ''
						});
					},
					fail: (err) => {
						this.exporting = false;
						this.$emit('error', { type: 'export_fail', message: '签名生成失败，请重试', raw: err });
					}
				};
				// #ifdef H5
				try {
					const tempFilePath = this._canvasNode.toDataURL('image/png');
					if (tempFilePath === 'data:,') throw new Error('Canvas export failed');
					exportParams.success({ tempFilePath });
				} catch (error) {
					exportParams.fail(error);
				}
				return;
				// #endif
				if (this._isCanvas2D && this._canvasNode) {
					exportParams.canvas = this._canvasNode;
					uni.canvasToTempFilePath(exportParams);
				} else {
					exportParams.canvasId = 'mycanvas';
					uni.canvasToTempFilePath(exportParams, this);
				}
			}
		}
	};
</script>

<style lang="scss" scoped>
	.free-sign-page {
		width: 100%;
		padding: 40rpx 24rpx 0;
		background-color: #efefef;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
	}

	.free-sign-canvas {
		width: 100%;
		height: 100%;
		background-color: #ffffff;
		border-radius: 10rpx;
		box-shadow: 0 7rpx 10rpx 0 rgba(0, 0, 0, 0.05);
	}

	.free-sign-footer {
		width: 100%;
		position: fixed;
		bottom: 0;
		left: 0;
		z-index: 88;
		height: 200rpx;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
	}

	.free-sign-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 92rpx;
		border-radius: 46rpx;
		font-size: 30rpx;
		box-sizing: border-box;
	}

	.free-sign-btn--ghost {
		width: 220rpx;
		margin-right: 24rpx;
		background: #ffffff;
		color: #324660;
		border: 1rpx solid #d7e2f1;
	}

	.free-sign-btn--primary {
		width: 340rpx;
		background: #3f72c5;
		color: #ffffff;
		font-weight: 600;
	}

	.free-sign-btn--disabled {
		opacity: 0.5;
	}

	/* #ifdef H5 */
	.free-sign-page--web {
		height: calc(100vh - var(--window-top, calc(0 * var(--tracing-px, 1px))) - var(--window-bottom, calc(0 * var(--tracing-px, 1px))));
		height: var(--signing-board-height, calc(100dvh - var(--window-top, calc(0 * var(--tracing-px, 1px))) - var(--window-bottom, calc(0 * var(--tracing-px, 1px)))));
		padding: calc(8 * var(--tracing-px, 1px)) calc(8 * var(--tracing-px, 1px)) 0;
		background: #f4f7fb;

		.web-canvas-host {
			flex: 1;
			min-height: 0;
			height: auto;
			overflow: hidden;
			border-radius: calc(10 * var(--tracing-px, 1px));
		}

		.free-sign-footer {
			position: static;
			flex: none;
			gap: calc(8 * var(--tracing-px, 1px));
			height: auto;
			padding: calc(6 * var(--tracing-px, 1px)) 0 max(calc(6 * var(--tracing-px, 1px)), env(safe-area-inset-bottom));
		}

		.free-sign-btn {
			width: min(35%, calc(112 * var(--tracing-px, 1px)));
			height: calc(40 * var(--tracing-px, 1px));
			margin: 0;
			border-radius: calc(20 * var(--tracing-px, 1px));
			font-size: calc(15 * var(--tracing-px, 1px));
			cursor: pointer;
		}
	}
	/* #endif */
</style>
