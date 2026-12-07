<template>
	<view class="sign-page" :class="{ 'sign-page--web': isWeb }" :style="isWeb ? { '--tracing-px': '1px' } : { width: windowWidth ? windowWidth + 'px' : '100vw', height: windowHeight ? windowHeight + 'px' : '100vh' }">
		<!-- 左侧操作栏（横握视觉为底部工具栏，适用于 ≤ 3 字全名一次横屏签署） -->
		<view class="tool-bar" :style="isWeb ? null : { width: toolBarWidth + 'px' }">
			<view class="tool-btn tool-btn--ghost" hover-class="tool-btn--pressed" @click="clear">
				<text class="rot-text tool-btn-label">重写</text>
			</view>
			<view class="tool-btn tool-btn--ghost" :class="{ 'tool-btn--disabled': !hasStrokes || isBusy }" hover-class="tool-btn--pressed" @click="undo">
				<text class="rot-text tool-btn-label">撤销</text>
			</view>
			<view class="tool-btn tool-btn--primary" :class="{ 'tool-btn--disabled': isBusy }" hover-class="tool-btn--pressed" @click="finish">
				<text class="rot-text tool-btn-label tool-btn-label--primary">{{ isBusy ? '提交中' : '确定' }}</text>
			</view>
		</view>

		<!-- 中间主签名画布（微信小程序端使用 Canvas 2D 同层渲染） -->
		<view class="canvas-stage">
			<!-- #ifdef H5 -->
			<view ref="webCanvasHost" class="web-canvas-host"></view>
			<!-- #endif -->
			<!-- #ifdef MP-WEIXIN -->
			<canvas
				type="2d"
				class="sign-canvas"
				:class="{ 'sign-canvas--hidden': confirmVisible && !isCanvas2D }"
				id="mycanvas"
				:style="{ width: canvasWidth + 'px', height: canvasHeight + 'px' }"
				:disable-scroll="true"
				@touchstart="touchstart"
				@touchmove="touchmove"
				@touchend="touchend"
				@touchcancel="touchend"
				@mousedown="mousedown"
				@mousemove="mousemove"
				@mouseup="mouseup"
				@mouseleave="mouseup"
			></canvas>
			<!-- #endif -->
			<!-- #ifndef MP-WEIXIN -->
			<!-- #ifndef H5 -->
			<canvas
				class="sign-canvas"
				:class="{ 'sign-canvas--hidden': confirmVisible }"
				canvas-id="mycanvas"
				id="mycanvas"
				:style="{ width: canvasWidth + 'px', height: canvasHeight + 'px' }"
				:disable-scroll="true"
				@touchstart="touchstart"
				@touchmove="touchmove"
				@touchend="touchend"
				@touchcancel="touchend"
				@mousedown="mousedown"
				@mousemove="mousemove"
				@mouseup="mouseup"
				@mouseleave="mouseup"
			></canvas>
			<!-- #endif -->
			<!-- #endif -->
		</view>

		<!-- 合并单行顶部提示栏（横握视觉唯一 1 行：红色警示/校验反馈 + 生僻字入口） -->
		<view class="sign-warn-bar" :style="isWeb ? null : { width: warnBarWidth + 'px' }">
			<view class="sign-warn-inner" :style="isWeb ? null : { width: warnTrackLength + 'px', height: warnBarWidth + 'px' }">
				<view class="sign-warn-icon"></view>
				<text class="sign-warn-text">{{ feedbackError || warnText }}</text>
				<block v-if="showRareEntry && canToggleManual">
					<text v-if="!isWeb" class="sign-warn-sep">|</text>
					<text v-if="!isWeb" class="sign-rare-tip">{{ manualMode ? '当前为生僻字手写签署，' : '姓名含生僻字无法描红？' }}</text>
					<text class="sign-rare-link" @click.stop="toggleManualMode">{{ manualMode ? '返回描红签署' : '生僻字签署入口' }}</text>
				</block>
			</view>
		</view>

		<!-- 签名异常二次确认提醒（横握旋转 90° 呈现；平时 v-if 为 false 书写零开销） -->
		<view v-if="confirmVisible" class="sign-confirm-mask" @touchmove.stop.prevent>
			<view class="sign-confirm-dialog sign-confirm-dialog--landscape" @click.stop>
				<text class="sign-confirm-title">{{ confirmTitle }}</text>
				<text v-if="confirmDetail" class="sign-confirm-detail">{{ confirmDetail }}</text>
				<view class="sign-confirm-warn">
					<view class="sign-warn-icon"></view>
					<text class="sign-confirm-warn-text">{{ warnText }}</text>
				</view>
				<view class="sign-confirm-actions">
					<view class="sign-confirm-btn sign-confirm-btn--ghost" hover-class="tool-btn--pressed" @click.stop="handleResignConfirm">
						<text class="sign-confirm-btn-text">重签</text>
					</view>
					<view class="sign-confirm-btn sign-confirm-btn--primary" hover-class="tool-btn--pressed" @click.stop="handleForceSubmit">
						<text class="sign-confirm-btn-text sign-confirm-btn-text--primary">确认提交</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 隐形 64x64 单字模板评估画布（仅在不支持内存离屏 Canvas 的平台提交校验时按需使用） -->
		<!-- #ifdef MP-WEIXIN -->
		<canvas
			type="2d"
			class="eval-canvas"
			id="evalCanvas"
			:style="{ width: evalGridSize + 'px', height: evalGridSize + 'px' }"
		></canvas>
		<!-- #endif -->
		<!-- #ifndef MP-WEIXIN -->
		<canvas
			class="eval-canvas"
			canvas-id="evalCanvas"
			id="evalCanvas"
			:style="{ width: evalGridSize + 'px', height: evalGridSize + 'px' }"
		></canvas>
		<!-- #endif -->
	</view>
</template>

<script>
	import { drawSignatureStroke, EVAL_GRID_SIZE, MAX_GRID_CHARS, SIGNATURE_FONT_FALLBACK, parseTargetName, computeGridLayout, findCellIndexForPoint, extractBinaryMaskFromRGBA, buildTemplateInfo, findEmptyTracingCells, formatEmptyCellsMessage, evaluateSignature } from '../../js_sdk/tracing.js';
	// #ifdef H5
	import { exportCanvasPng, getWebCanvasPoint, mountWebCanvas } from '../../js_sdk/web-canvas.js';
	// #endif

	const TOOL_BAR_WIDTH = 62;
	const WARN_BAR_WIDTH = 34;
	const CANVAS_PADDING = 8;
	const MIN_POINT_DIST_SQ = 16; // 4px 采样步进，过滤手抖冗余点并降低曲线段数
	const DRAW_BATCH_MS = 16;
	let isWeb = false;
	// #ifdef H5
	isWeb = true;
	// #endif

	export default {
		name: 'tracing-sign-landscape',
		props: {
			name: { type: String, default: '' },
			maxChars: { type: Number, default: MAX_GRID_CHARS },
			fontFamily: { type: String, default: '' },
			reviewMode: { type: String, default: 'weak' },
			submitting: { type: Boolean, default: false },
			warnText: { type: String, default: '请完整签名，签名与姓名不一致会审核失败' },
			confirmTitle: { type: String, default: '签名确认提醒' },
			emptyToast: { type: String, default: '请完整签名' },
			inkColor: { type: String, default: '#182230' },
			strokeWidth: { type: Number, default: 4.8 },
			showRareEntry: { type: Boolean, default: true }
		},
		data() {
			return {
				isWeb,
				hasStrokes: false,
				exporting: false,
				windowWidth: 0,
				windowHeight: 0,
				canvasWidth: 260,
				canvasHeight: 580,
				toolBarWidth: TOOL_BAR_WIDTH,
				warnBarWidth: WARN_BAR_WIDTH,
				evalGridSize: EVAL_GRID_SIZE,
				targetName: '',
				parsedName: { displayName: '', chars: [], useTracing: false, reason: 'empty' },
				hasTracingCells: false,
				hasMissingGlyph: false,
				manualMode: false,
				failedAttempts: 0,
				feedbackError: '',
				confirmVisible: false,
				confirmDetail: '',
				isCanvas2D: false
			};
		},
		computed: {
			isBusy() {
				return !!(this.submitting || this.exporting);
			},
			canToggleManual() {
				return !!(this.parsedName && this.parsedName.useTracing && this.parsedName.chars.length);
			},
			isTracingActive() {
				return this.canToggleManual && !this.manualMode && this.hasTracingCells;
			},
			writingOrientation() {
				return this.isWeb ? 'portrait' : 'landscape';
			},
			warnTrackLength() {
				return Math.max(300, (this.windowHeight || 667) - 16);
			}
		},
		watch: {
			name(nextVal) {
				const cleaned = String(nextVal || '').trim();
				if (cleaned === this.targetName) return;
				this.applyTargetName(cleaned);
				this.recomputeCanvasSize();
				this.rebuildGridAndRedraw();
			}
		},
		created() {
			this.ensureRuntimeState();
			this.applyTargetName(this.name);
			if (this.isWeb) return;
			if (!this.shouldUseCanvas2D() && typeof uni !== 'undefined' && typeof uni.createCanvasContext === 'function') {
				this._ctx = uni.createCanvasContext('mycanvas', this);
				this.applyInkStyle(this._ctx);
			}
			this.initWindowLayout();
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
				this._evalCanvasNode = null;
				this._evalCtx = null;
				this._offscreenCanvas = null;
				this._offscreenCtx = null;
			},

			ensureRuntimeState() {
				if (!this._strokes) this._strokes = [];
				if (!this._failedCellIndices) this._failedCellIndices = [];
				if (!this._templateMap) this._templateMap = Object.create(null);
				if (!this._missingGlyphMap) this._missingGlyphMap = Object.create(null);
				if (!this._cellStates) this._cellStates = Object.create(null);
				if (!this._gridLayout) this._gridLayout = { width: 0, height: 0, mode: 'free', cells: [], freeRect: null };
				if (this._activeStroke === undefined) this._activeStroke = null;
				if (this._lastFlushedIndex === undefined) this._lastFlushedIndex = 0;
				if (this._lastDrawAt === undefined) this._lastDrawAt = 0;
				if (this._drawTimer === undefined) this._drawTimer = null;
				if (this._inFlightGuard === undefined) this._inFlightGuard = null;
				if (this._drawingInFlight === undefined) this._drawingInFlight = false;
				if (this._hasUnflushedPoints === undefined) this._hasUnflushedPoints = false;
				if (this._inkReady === undefined) this._inkReady = false;
				if (this._freeRectFailed === undefined) this._freeRectFailed = false;
				if (this._validating === undefined) this._validating = false;
				if (this._isCanvas2D === undefined) this._isCanvas2D = false;
				if (this._canvasNode === undefined) this._canvasNode = null;
				if (this._canvasRect === undefined) this._canvasRect = null;
				if (this._canvas2DInitPending === undefined) this._canvas2DInitPending = false;
				if (this._evalCanvasNode === undefined) this._evalCanvasNode = null;
				if (this._evalCtx === undefined) this._evalCtx = null;
				if (this._platform === undefined) this._platform = '';
				if (this._pixelRatio === undefined) this._pixelRatio = 2;
			},

			shouldUseCanvas2D() {
				let prefer = false;
				// #ifdef MP-WEIXIN
				prefer = true;
				// #endif
				return prefer && typeof uni !== 'undefined' && typeof uni.createSelectorQuery === 'function';
			},

			syncCanvas2DSize() {
				if (!this._isCanvas2D || !this._canvasNode || !this._ctx) return;
				const dpr = this._pixelRatio || 2;
				const logicalW = Math.max(1, Math.round(this.canvasWidth || (this._canvasRect && this._canvasRect.width) || 260));
				const logicalH = Math.max(1, Math.round(this.canvasHeight || (this._canvasRect && this._canvasRect.height) || 580));
				const targetW = Math.round(logicalW * dpr);
				const targetH = Math.round(logicalH * dpr);
				const resized = this._canvasNode.width !== targetW || this._canvasNode.height !== targetH;
				if (resized) {
					this._canvasNode.width = targetW;
					this._canvasNode.height = targetH;
				}
				if (typeof this._ctx.setTransform === 'function') {
					this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
				} else if (resized && typeof this._ctx.scale === 'function') {
					this._ctx.scale(dpr, dpr);
				}
				this._inkReady = false;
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
						this._canvasRect = {
							left: Number(info.left) || 0,
							top: Number(info.top) || 0,
							width: Number(info.width) || this.canvasWidth,
							height: Number(info.height) || this.canvasHeight
						};
					});
				} catch (e) {}
			},

			drawWithFallback(ctx, reserve, onDone) {
				if (!ctx || typeof ctx.draw !== 'function') {
					if (typeof onDone === 'function') onDone();
					return;
				}
				if (typeof onDone !== 'function') {
					ctx.draw(reserve);
					return;
				}
				let settled = false;
				let guard = null;
				const done = () => {
					if (settled) return;
					settled = true;
					if (guard) {
						clearTimeout(guard);
						guard = null;
					}
					onDone();
				};
				ctx.draw(reserve, done);
				if (!settled && typeof setTimeout === 'function') {
					guard = setTimeout(done, 80);
				}
			},

			initCanvas(retried = false) {
				this.ensureRuntimeState();
				if (this._unmounted || this._canvas2DInitPending) return;
				// #ifdef H5
				this.initWebCanvas();
				return;
				// #endif
				// #ifndef H5
				if (!this.shouldUseCanvas2D()) {
					if (!this._ctx && typeof uni !== 'undefined' && typeof uni.createCanvasContext === 'function') {
						this._ctx = uni.createCanvasContext('mycanvas', this);
						this.applyInkStyle(this._ctx);
						this.renderCanvas({ includeGuides: true });
					}
					this.measureLegacyCanvasRect();
					return;
				}
				this._canvas2DInitPending = true;
				const query = uni.createSelectorQuery();
				const scoped = typeof query.in === 'function' ? query.in(this) : query;
				scoped
					.select('#mycanvas')
					.fields({ node: true, size: true, rect: true })
					.exec((res) => {
						this._canvas2DInitPending = false;
						if (this._unmounted) return;
						const info = Array.isArray(res) ? res[0] : res;
						const node = info && info.node;
						const ctx = node && typeof node.getContext === 'function' ? node.getContext('2d') : null;
						if (node && ctx) {
							this._canvasNode = node;
							this._ctx = ctx;
							this._isCanvas2D = true;
							this.isCanvas2D = true;
							const rectW = Number(info.width) || this.canvasWidth;
							const rectH = Number(info.height) || this.canvasHeight;
							this._canvasRect = {
								left: Number(info.left) || 0,
								top: Number(info.top) || 0,
								width: rectW,
								height: rectH
							};
							if (rectW > 0 && rectH > 0 && (Math.abs(rectW - this.canvasWidth) > 1 || Math.abs(rectH - this.canvasHeight) > 1)) {
								this.canvasWidth = Math.floor(rectW);
								this.canvasHeight = Math.floor(rectH);
								this.rebuildGridLayout();
							}
							this.syncCanvas2DSize();
							this.renderCanvas({ includeGuides: true });
							return;
						}
						if (!retried && typeof setTimeout === 'function') {
							setTimeout(() => this.initCanvas(true), 50);
							return;
						}
						if (!this._ctx && typeof uni !== 'undefined' && typeof uni.createCanvasContext === 'function') {
							this._isCanvas2D = false;
							this.isCanvas2D = false;
							this._ctx = uni.createCanvasContext('mycanvas', this);
							this.applyInkStyle(this._ctx);
							this.renderCanvas({ includeGuides: true });
						}
						this.measureLegacyCanvasRect();
					});
				// #endif
			},

			// #ifdef H5
			initWebCanvas() {
				if (!this._canvasNode) this._stopWebCanvas = mountWebCanvas(this, this.$refs.webCanvasHost);
			},

			resizeWebCanvas() {
				if (this._unmounted || !this._canvasNode) return;
				const width = this._canvasNode.clientWidth;
				const height = this._canvasNode.clientHeight;
				if (!width || !height) return;
				const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
				if (width === this.canvasWidth && height === this.canvasHeight && dpr === this._pixelRatio &&
					this._canvasNode.width === Math.round(width * dpr) && this._canvasNode.height === Math.round(height * dpr)) return;

				if (this._activeStroke) this.touchend();
				const previous = this._gridLayout;
				this._pixelRatio = dpr;
				this.canvasWidth = width;
				this.canvasHeight = height;
				this.rebuildGridLayout();
				this.repositionWebStrokes(previous, this._gridLayout);
				this.redraw();
			},

			repositionWebStrokes(previous, next) {
				for (const stroke of this._strokes) {
					const from = this.isTracingActive && previous.cells[stroke.cellIndex];
					const to = this.isTracingActive && next.cells[stroke.cellIndex];
					const scale = from && to ? to.size / from.size : Math.min(next.width / previous.width, next.height / previous.height);
					const fromX = from ? from.cx : previous.width / 2;
					const fromY = from ? from.cy : previous.height / 2;
					const toX = to ? to.cx : next.width / 2;
					const toY = to ? to.cy : next.height / 2;
					for (const point of stroke.points) {
						point.x = toX + (point.x - fromX) * scale;
						point.y = toY + (point.y - fromY) * scale;
					}
				}
			},
			// #endif

			getCanvasFontFamily() {
				return this.fontFamily || SIGNATURE_FONT_FALLBACK;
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

			applyTargetName(name) {
				this.ensureRuntimeState();
				const cleaned = String(name || '').trim();
				this.targetName = cleaned;
				this.parsedName = parseTargetName(cleaned, { maxChars: this.maxChars || MAX_GRID_CHARS });
				this.rebuildGridLayout();
			},

			recomputeCanvasSize() {
				if (!this.windowWidth || !this.windowHeight) return;
				const stageWidth = Math.max(
					150,
					this.windowWidth - this.toolBarWidth - this.warnBarWidth - CANVAS_PADDING * 2
				);
				const stageHeight = Math.max(260, this.windowHeight - CANVAS_PADDING * 2);
				this.canvasWidth = Math.floor(stageWidth);
				this.canvasHeight = Math.floor(stageHeight);
			},

			applySystemMetrics(res) {
				if (!res || this._unmounted) return;
				this.ensureRuntimeState();
				this._platform = String(res.platform || '').toLowerCase();
				const dpr = Number(res.pixelRatio) || 2;
				this._pixelRatio = dpr < 1 ? 1 : dpr > 2 ? 2 : dpr;
				this.windowWidth = res.windowWidth || 375;
				this.windowHeight = res.windowHeight || 667;
				this.recomputeCanvasSize();
				this.rebuildGridAndRedraw();
			},

			readRuntimeMetricsSync() {
				const getWin =
					(typeof uni !== 'undefined' && typeof uni.getWindowInfo === 'function' && (() => uni.getWindowInfo())) ||
					(typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function' && (() => wx.getWindowInfo())) ||
					null;
				const getDev =
					(typeof uni !== 'undefined' && typeof uni.getDeviceInfo === 'function' && (() => uni.getDeviceInfo())) ||
					(typeof wx !== 'undefined' && typeof wx.getDeviceInfo === 'function' && (() => wx.getDeviceInfo())) ||
					null;
				if (getWin) {
					try {
						const win = getWin() || {};
						let dev = {};
						if (getDev) {
							try {
								dev = getDev() || {};
							} catch (e) {}
						}
						const merged = Object.assign({}, dev, win);
						if (merged.windowWidth) return merged;
					} catch (e) {}
				}
				if (typeof uni !== 'undefined' && typeof uni.getSystemInfoSync === 'function') {
					try {
						const info = uni.getSystemInfoSync();
						if (info && info.windowWidth) return info;
					} catch (e) {}
				}
				return null;
			},

			initWindowLayout() {
				const info = this.readRuntimeMetricsSync();
				if (info) {
					this.applySystemMetrics(info);
					return;
				}
				if (typeof uni !== 'undefined' && typeof uni.getSystemInfo === 'function') {
					uni.getSystemInfo({
						success: (res) => this.applySystemMetrics(res)
					});
				}
			},

			applyInkStyle(ctx, lineWidth = this.strokeWidth) {
				if (!ctx) return;
				const color = this.inkColor || '#182230';
				if (typeof ctx.setStrokeStyle === 'function') ctx.setStrokeStyle(color);
				else ctx.strokeStyle = color;
				if (typeof ctx.setFillStyle === 'function') ctx.setFillStyle(color);
				else ctx.fillStyle = color;
				if (typeof ctx.setLineWidth === 'function') ctx.setLineWidth(lineWidth);
				else ctx.lineWidth = lineWidth;
				if (typeof ctx.setLineCap === 'function') ctx.setLineCap('round');
				else ctx.lineCap = 'round';
				if (typeof ctx.setLineJoin === 'function') ctx.setLineJoin('round');
				else ctx.lineJoin = 'round';
				this._inkReady = true;
			},

			rebuildGridLayout() {
				this.ensureRuntimeState();
				const chars = this.parsedName && this.parsedName.useTracing ? this.parsedName.chars : [];
				this._gridLayout = computeGridLayout(this.canvasWidth, this.canvasHeight, chars, {
					maxChars: this.maxChars || MAX_GRID_CHARS,
					horizontal: this.isWeb
				});
				this.hasTracingCells = this._gridLayout.cells.length > 0;
			},

			rebuildGridAndRedraw() {
				this.rebuildGridLayout();
				this.renderCanvas({ includeGuides: true });
			},

			redraw() {
				this.renderCanvas({ includeGuides: true });
			},

			drawGuideLayer(ctx) {
				const w = this.canvasWidth;
				const h = this.canvasHeight;
				if (!ctx || typeof ctx.fillRect !== 'function') return;

				ctx.save();
				ctx.setFillStyle ? ctx.setFillStyle('#ffffff') : (ctx.fillStyle = '#ffffff');
				ctx.fillRect(0, 0, w, h);

				if (this.isTracingActive) {
					const cells = this._gridLayout.cells || [];
					for (let i = 0; i < cells.length; i++) {
						this.drawTracingCell(ctx, cells[i]);
					}
				} else {
					this.drawFreeGuide(ctx);
				}
				ctx.restore();
			},

			drawTracingCell(ctx, cell) {
				const state = this._cellStates[cell.index];
				const isMissing = !!this._missingGlyphMap[cell.char];
				let borderColor = this.isWeb ? '#e3b9bf' : '#c8d6ea';
				let bgTint = '';
				if (state === 'failed') {
					borderColor = '#e54f4f';
					bgTint = 'rgba(229, 79, 79, 0.07)';
				} else if (state === 'passed') {
					borderColor = '#2f8f7c';
					bgTint = 'rgba(47, 143, 124, 0.04)';
				}

				if (bgTint) {
					ctx.save();
					ctx.setFillStyle ? ctx.setFillStyle(bgTint) : (ctx.fillStyle = bgTint);
					ctx.fillRect(cell.x, cell.y, cell.size, cell.size);
					ctx.restore();
				}

				ctx.save();
				const gridColor = this.isWeb ? '#f1d8dc' : '#ecf2fa';
				ctx.setStrokeStyle ? ctx.setStrokeStyle(gridColor) : (ctx.strokeStyle = gridColor);
				ctx.setLineWidth ? ctx.setLineWidth(1) : (ctx.lineWidth = 1);
				if (this.isWeb) ctx.setLineDash([4, 4]);
				ctx.beginPath();
				ctx.moveTo(cell.x, cell.cy);
				ctx.lineTo(cell.x + cell.size, cell.cy);
				ctx.moveTo(cell.cx, cell.y);
				ctx.lineTo(cell.cx, cell.y + cell.size);
				if (this.isWeb) {
					ctx.moveTo(cell.x, cell.y);
					ctx.lineTo(cell.x + cell.size, cell.y + cell.size);
					ctx.moveTo(cell.x + cell.size, cell.y);
					ctx.lineTo(cell.x, cell.y + cell.size);
				}
				ctx.stroke();
				if (this.isWeb) ctx.setLineDash([]);

				ctx.setStrokeStyle ? ctx.setStrokeStyle(borderColor) : (ctx.strokeStyle = borderColor);
				const borderWidth = state === 'failed' ? 2.5 : state ? 2 : 1.5;
				ctx.setLineWidth ? ctx.setLineWidth(borderWidth) : (ctx.lineWidth = borderWidth);
				ctx.strokeRect(cell.x, cell.y, cell.size, cell.size);
				ctx.restore();

				ctx.save();
				ctx.translate(cell.cx, cell.cy);
				if (!this.isWeb) ctx.rotate(Math.PI / 2);
				if (typeof ctx.setTextAlign === 'function') ctx.setTextAlign('center');
				else ctx.textAlign = 'center';
				if (typeof ctx.setTextBaseline === 'function') ctx.setTextBaseline('middle');
				else ctx.textBaseline = 'middle';

				if (!isMissing) {
					if (typeof ctx.setFontSize === 'function') ctx.setFontSize(cell.fontSize);
					ctx.font = `normal ${cell.fontSize}px ${this.getCanvasFontFamily()}`;
					let glyphColor = state === 'failed' ? 'rgba(229, 79, 79, 0.22)' : 'rgba(63, 114, 197, 0.20)';
					if (this.isWeb) glyphColor = 'rgba(0, 0, 0, 0.22)';
					ctx.setFillStyle ? ctx.setFillStyle(glyphColor) : (ctx.fillStyle = glyphColor);
					ctx.fillText(cell.char, 0, 0);
				} else {
					if (typeof ctx.setFontSize === 'function') ctx.setFontSize(14);
					ctx.font = 'normal 14px sans-serif';
					ctx.setFillStyle ? ctx.setFillStyle('rgba(124, 139, 160, 0.72)') : (ctx.fillStyle = 'rgba(124, 139, 160, 0.72)');
					ctx.fillText('生僻字·请手写', 0, 0);
				}
				ctx.restore();
			},

			drawFreeGuide(ctx) {
				const rect = this._gridLayout && this._gridLayout.freeRect;
				if (!rect) return;
				const isFailed = !!this._freeRectFailed;

				ctx.save();
				if (isFailed) {
					ctx.setFillStyle ? ctx.setFillStyle('rgba(229, 79, 79, 0.06)') : (ctx.fillStyle = 'rgba(229, 79, 79, 0.06)');
					ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
				}
				ctx.setStrokeStyle ? ctx.setStrokeStyle(isFailed ? '#e54f4f' : '#d2deee') : (ctx.strokeStyle = isFailed ? '#e54f4f' : '#d2deee');
				ctx.setLineWidth ? ctx.setLineWidth(isFailed ? 2.5 : 1.5) : (ctx.lineWidth = isFailed ? 2.5 : 1.5);
				ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);

				ctx.setStrokeStyle ? ctx.setStrokeStyle('#ecf2fa') : (ctx.strokeStyle = '#ecf2fa');
				ctx.setLineWidth ? ctx.setLineWidth(1) : (ctx.lineWidth = 1);
				ctx.beginPath();
				if (this.isWeb) {
					const midY = rect.y + rect.height / 2;
					ctx.moveTo(rect.x + 12, midY);
					ctx.lineTo(rect.x + rect.width - 12, midY);
				} else {
					const midX = rect.x + rect.width / 2;
					ctx.moveTo(midX, rect.y + 12);
					ctx.lineTo(midX, rect.y + rect.height - 12);
				}
				ctx.stroke();

				if (!this._strokes.length) {
					ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
					if (!this.isWeb) ctx.rotate(Math.PI / 2);
					if (typeof ctx.setTextAlign === 'function') ctx.setTextAlign('center');
					else ctx.textAlign = 'center';
					if (typeof ctx.setTextBaseline === 'function') ctx.setTextBaseline('middle');
					else ctx.textBaseline = 'middle';
					if (typeof ctx.setFontSize === 'function') ctx.setFontSize(20);
					ctx.font = `normal 20px ${this.getCanvasFontFamily()}`;
					ctx.setFillStyle ? ctx.setFillStyle('rgba(154, 169, 187, 0.45)') : (ctx.fillStyle = 'rgba(154, 169, 187, 0.45)');
					ctx.fillText('请在此工整书写姓名', 0, 0);
				}
				ctx.restore();
			},

			renderCanvas({ includeGuides = true, onDone } = {}) {
				this.ensureRuntimeState();
				const ctx = this._ctx;
				if (!ctx || typeof ctx.clearRect !== 'function') {
					if (typeof onDone === 'function') onDone();
					return;
				}

				if (this._isCanvas2D) {
					this.syncCanvas2DSize();
				}
				ctx.clearRect(0, 0, this.canvasWidth, this.canvasHeight);
				if (includeGuides) {
					this.drawGuideLayer(ctx);
				}
				this.drawStrokes(ctx);
				if (this._isCanvas2D || typeof ctx.draw !== 'function') {
					if (typeof onDone === 'function') onDone();
					return;
				}
				this.drawWithFallback(ctx, false, onDone);
			},

			drawStrokes(ctx) {
				this.applyInkStyle(ctx);
				for (const stroke of this._strokes) {
					drawSignatureStroke(ctx, stroke, this.strokeWidth);
				}
			},

			getTouchPoint(e) {
				// #ifdef H5
				if (this._canvasNode) return getWebCanvasPoint(this._canvasNode, e, this.canvasWidth, this.canvasHeight);
				// #endif
				const touch = (e && e.changedTouches && e.changedTouches[0]) || (e && e.touches && e.touches[0]) || e;
				if (!touch) return null;
				const cx = touch.clientX != null ? touch.clientX : touch.pageX;
				const cy = touch.clientY != null ? touch.clientY : touch.pageY;
				if (this._isCanvas2D && this._canvasRect && typeof cx === 'number' && typeof cy === 'number') {
					const rect = this._canvasRect;
					return {
						x: cx - rect.left,
						y: cy - rect.top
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

				const wasEmpty = this._strokes.length === 0;
				const cellIndex = this.isTracingActive ? findCellIndexForPoint(pt.x, pt.y, this._gridLayout.cells) : -1;
				const stroke = { cellIndex, points: [pt] };

				this._activeStroke = stroke;
				this._strokes.push(stroke);
				this._lastFlushedIndex = 0;
				this._lastDrawAt = Date.now();

				if (this.feedbackError) {
					this.feedbackError = '';
				}

				if ((wasEmpty || this._freeRectFailed) && !this.isTracingActive) {
					this._freeRectFailed = false;
					this.renderCanvas({ includeGuides: true });
					return;
				}
				if (cellIndex >= 0 && this._cellStates[cellIndex] === 'failed') {
					delete this._cellStates[cellIndex];
					this.renderCanvas({ includeGuides: true });
					return;
				}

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

			undo() {
				if (this.isBusy) return;
				this.ensureRuntimeState();
				if (!this._strokes.length) return;
				this.cancelDrawBatch();
				this._strokes.pop();
				this._activeStroke = null;
				this.hasStrokes = this._strokes.length > 0;
				this._cellStates = Object.create(null);
				this._freeRectFailed = false;
				this.feedbackError = '';
				this.renderCanvas({ includeGuides: true });
			},

			clear() {
				if (this.isBusy) return;
				this.ensureRuntimeState();
				this.cancelDrawBatch();
				this._strokes = [];
				this._failedCellIndices = [];
				this._activeStroke = null;
				this.hasStrokes = false;
				this._cellStates = Object.create(null);
				this._freeRectFailed = false;
				this.feedbackError = '';
				this.renderCanvas({ includeGuides: true });
				this.$emit('clear');
				this.$emit('cancel');
			},

			toggleManualMode() {
				if (this.isBusy || !this.canToggleManual) return;
				this.ensureRuntimeState();
				this.cancelDrawBatch();
				const nextManual = !this.manualMode;
				this.manualMode = nextManual;
				this._strokes = [];
				this._failedCellIndices = [];
				this._activeStroke = null;
				this.hasStrokes = false;
				this._cellStates = Object.create(null);
				this._freeRectFailed = false;
				this.feedbackError = '';
				this.renderCanvas({ includeGuides: true });
				this.$emit('mode-change', { manualMode: nextManual });
				uni.showToast({
					title: nextManual ? '已切至手动签署，请工整手写姓名' : '已切回描红签署模式',
					icon: 'none',
					duration: 1800
				});
			},

			readCharRGBAViaOffscreen(char, size) {
				const fontSize = Math.round(size * 0.74);
				const fontCss = `normal ${fontSize}px ${this.getCanvasFontFamily()}`;

				// #ifdef H5
				if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
					try {
						if (!this._offscreenCanvas) {
							this._offscreenCanvas = document.createElement('canvas');
							this._offscreenCtx = this._offscreenCanvas.getContext('2d');
						}
						const canvas = this._offscreenCanvas;
						const ctx = this._offscreenCtx;
						if (ctx) {
							if (canvas.width !== size) canvas.width = size;
							if (canvas.height !== size) canvas.height = size;
							ctx.clearRect(0, 0, size, size);
							ctx.font = fontCss;
							ctx.textAlign = 'center';
							ctx.textBaseline = 'middle';
							ctx.fillStyle = '#000000';
							ctx.fillText(char, size / 2, size / 2);
							return Promise.resolve(ctx.getImageData(0, 0, size, size).data);
						}
					} catch (e) {}
				}
				// #endif

				const createOffscreen =
					(typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function' && ((opts) => wx.createOffscreenCanvas(opts))) ||
					(typeof uni !== 'undefined' && typeof uni.createOffscreenCanvas === 'function' && ((opts) => uni.createOffscreenCanvas(opts))) ||
					null;
				if (createOffscreen && !this._offscreenTextBroken) {
					try {
						if (!this._offscreenCanvas) {
							const created = createOffscreen({ type: '2d', width: size, height: size });
							if (created) {
								this._offscreenCanvas = created;
								this._offscreenCtx = created.getContext && created.getContext('2d');
							}
						}
						const offscreen = this._offscreenCanvas;
						const ctx = this._offscreenCtx;
						if (offscreen && ctx && typeof ctx.getImageData === 'function') {
							if (offscreen.width !== size) offscreen.width = size;
							if (offscreen.height !== size) offscreen.height = size;
							ctx.clearRect(0, 0, size, size);
							ctx.font = fontCss;
							ctx.textAlign = 'center';
							ctx.textBaseline = 'middle';
							ctx.fillStyle = '#000000';
							ctx.fillText(char, size / 2, size / 2);
							const data = ctx.getImageData(0, 0, size, size).data;
							if (this._offscreenTextVerified) {
								return Promise.resolve(data);
							}
							const mask = extractBinaryMaskFromRGBA(data, size, size);
							if (mask.pixelCount >= 10) {
								this._offscreenTextVerified = true;
								return Promise.resolve(data);
							}
							ctx.clearRect(0, 0, size, size);
							ctx.fillText('十', size / 2, size / 2);
							const probe = extractBinaryMaskFromRGBA(ctx.getImageData(0, 0, size, size).data, size, size);
							if (probe.pixelCount >= 10) {
								this._offscreenTextVerified = true;
								return Promise.resolve(data);
							}
							this._offscreenTextBroken = true;
						}
					} catch (e) {
						this._offscreenTextBroken = true;
					}
				}

				if (this.shouldUseCanvas2D()) {
					return new Promise((resolve) => {
						const drawAndRead = (node, evalCtx) => {
							try {
								if (node.width !== size) node.width = size;
								if (node.height !== size) node.height = size;
								evalCtx.clearRect(0, 0, size, size);
								evalCtx.font = fontCss;
								evalCtx.textAlign = 'center';
								evalCtx.textBaseline = 'middle';
								evalCtx.fillStyle = '#000000';
								evalCtx.fillText(char, size / 2, size / 2);
								resolve(evalCtx.getImageData(0, 0, size, size).data);
							} catch (e) {
								resolve(null);
							}
						};
						if (this._evalCanvasNode && this._evalCtx) {
							drawAndRead(this._evalCanvasNode, this._evalCtx);
							return;
						}
						const query = uni.createSelectorQuery();
						const scoped = typeof query.in === 'function' ? query.in(this) : query;
						scoped
							.select('#evalCanvas')
							.fields({ node: true, size: true })
							.exec((res) => {
								const info = Array.isArray(res) ? res[0] : res;
								const node = info && info.node;
								const evalCtx = node && typeof node.getContext === 'function' ? node.getContext('2d') : null;
								if (node && evalCtx && typeof evalCtx.getImageData === 'function') {
									this._evalCanvasNode = node;
									this._evalCtx = evalCtx;
									drawAndRead(node, evalCtx);
								} else {
									resolve(null);
								}
							});
					});
				}

				return new Promise((resolve) => {
					if (typeof uni === 'undefined' || typeof uni.canvasGetImageData !== 'function') {
						resolve(null);
						return;
					}
					const evalCtx = uni.createCanvasContext('evalCanvas', this);
					if (!evalCtx || typeof evalCtx.draw !== 'function') {
						resolve(null);
						return;
					}
					evalCtx.clearRect(0, 0, size, size);
					if (typeof evalCtx.setFontSize === 'function') evalCtx.setFontSize(fontSize);
					evalCtx.font = fontCss;
					if (typeof evalCtx.setTextAlign === 'function') evalCtx.setTextAlign('center');
					else evalCtx.textAlign = 'center';
					if (typeof evalCtx.setTextBaseline === 'function') evalCtx.setTextBaseline('middle');
					else evalCtx.textBaseline = 'middle';
					if (typeof evalCtx.setFillStyle === 'function') evalCtx.setFillStyle('#000000');
					else evalCtx.fillStyle = '#000000';
					evalCtx.fillText(char, size / 2, size / 2);
					this.drawWithFallback(evalCtx, false, () => {
						setTimeout(() => {
							let readSettled = false;
							let readGuard = null;
							const finishRead = (data) => {
								if (readSettled) return;
								readSettled = true;
								if (readGuard) {
									clearTimeout(readGuard);
									readGuard = null;
								}
								resolve(data || null);
							};
							uni.canvasGetImageData(
								{
									canvasId: 'evalCanvas',
									x: 0,
									y: 0,
									width: size,
									height: size,
									success: (res) => finishRead(res && res.data ? res.data : null),
									fail: () => finishRead(null)
								},
								this
							);
							if (!readSettled && typeof setTimeout === 'function') {
								readGuard = setTimeout(() => finishRead(null), 240);
							}
						}, 30);
					});
				});
			},

			async prepareTemplates() {
				this.ensureRuntimeState();
				const chars = (this.parsedName && this.parsedName.useTracing && this.parsedName.chars) || [];
				if (!chars.length) return;
				const runId = (this._templateRunId = (this._templateRunId || 0) + 1);

				let missingChanged = false;
				for (let i = 0; i < chars.length; i++) {
					const ch = chars[i];
					if (this._templateMap[ch]) continue;
					const rgba = await this.readCharRGBAViaOffscreen(ch, this.evalGridSize);
					if (this._unmounted || runId !== this._templateRunId) return;
					if (!rgba) continue;
					const info = buildTemplateInfo(rgba, this.evalGridSize, this.evalGridSize, null);
					this._templateMap[ch] = info;
					if (info.missingGlyph && !this._missingGlyphMap[ch]) {
						this._missingGlyphMap[ch] = true;
						missingChanged = true;
					}
				}

				const anyMissing = chars.some((ch) => !!this._missingGlyphMap[ch]);
				if (anyMissing !== this.hasMissingGlyph) {
					this.hasMissingGlyph = anyMissing;
				}
				if (missingChanged && !this._activeStroke) {
					this.renderCanvas({ includeGuides: true });
				}
			},

			async runValidation() {
				this.ensureRuntimeState();
				if (this.isTracingActive) {
					await this.prepareTemplates();
				}
				return evaluateSignature({
					cells: this._gridLayout.cells,
					templateMap: this._templateMap,
					strokes: this._strokes,
					attempt: this.failedAttempts,
					mode: this.reviewMode || 'weak',
					useTracing: this.isTracingActive,
					canvasWidth: this.canvasWidth,
					canvasHeight: this.canvasHeight,
					gridSize: this.evalGridSize,
					orientation: this.writingOrientation
				});
			},

			blockEmptyCells(emptyIndices, message) {
				const emptyStates = Object.create(null);
				(emptyIndices || []).forEach((idx) => {
					emptyStates[idx] = 'failed';
				});
				const errMsg = message || this.emptyToast || '请完整签名';
				this._cellStates = emptyStates;
				this._freeRectFailed = false;
				this.feedbackError = errMsg;
				this.confirmVisible = false;
				this.confirmDetail = '';
				this.renderCanvas({ includeGuides: true });
				uni.showToast({
					title: this.emptyToast || '请完整签名',
					icon: 'none',
					duration: 2000,
					mask: false
				});
			},

			blockFreeEmpty(message) {
				const errMsg = message || this.emptyToast || '请完整签名';
				this._freeRectFailed = true;
				this.feedbackError = errMsg;
				this.confirmVisible = false;
				this.confirmDetail = '';
				this.renderCanvas({ includeGuides: true });
				uni.showToast({
					title: this.emptyToast || '请完整签名',
					icon: 'none',
					duration: 2000,
					mask: false
				});
			},

			async finish() {
				if (this.isBusy || this._validating) return;
				this.ensureRuntimeState();

				if (this.isTracingActive) {
					const emptyCells = findEmptyTracingCells(this._gridLayout.cells, this._strokes, this.writingOrientation, this.evalGridSize);
					if (emptyCells.length > 0) {
						this.blockEmptyCells(
							emptyCells.map((cell) => cell.index),
							formatEmptyCellsMessage(emptyCells)
						);
						return;
					}
				} else if (!this._strokes.length) {
					this.blockFreeEmpty(this.emptyToast || '请完整签名');
					return;
				}

				this._validating = true;
				let result;
				try {
					result = await this.runValidation();
				} finally {
					this._validating = false;
				}
				if (this._unmounted || !result) return;

				if (result.hasEmptyCells) {
					this.blockEmptyCells(result.emptyIndices, result.message);
					return;
				}
				if (!this.isTracingActive && result.status === 'empty') {
					this.blockFreeEmpty(result.message || this.emptyToast || '请完整签名');
					return;
				}

				const nextStates = Object.create(null);
				const failedIndices = [];
				(result.cellResults || []).forEach((item) => {
					nextStates[item.index] = item.passed ? 'passed' : 'failed';
					if (!item.passed) failedIndices.push(item.index);
				});
				this._cellStates = nextStates;
				this._failedCellIndices = failedIndices;
				this._freeRectFailed = !this.isTracingActive && !result.passed;

				if (!result.passed) {
					this.failedAttempts += 1;
					this.feedbackError = result.message || '请按虚字规范书写';
					this.confirmDetail = this.feedbackError;
					this.confirmVisible = true;
					this.renderCanvas({ includeGuides: true });
					return;
				}

				this._failedCellIndices = [];
				this.feedbackError = '';
				await this.exportAndEmit({ forced: false, result });
			},

			strokeBelongsToFailedCells(stroke, failedMap, failedCells) {
				if (!stroke) return false;
				if (stroke.cellIndex != null && stroke.cellIndex >= 0) {
					return !!failedMap[stroke.cellIndex];
				}
				const pts = Array.isArray(stroke.points) ? stroke.points : [];
				for (let i = 0; i < pts.length; i++) {
					const p = pts[i];
					for (let j = 0; j < failedCells.length; j++) {
						const c = failedCells[j];
						if (p.x >= c.x && p.x <= c.x + c.size && p.y >= c.y && p.y <= c.y + c.size) {
							return true;
						}
					}
				}
				return false;
			},

			handleResignConfirm() {
				this.ensureRuntimeState();
				this.confirmVisible = false;
				this.confirmDetail = '';
				if (this.isTracingActive && this._failedCellIndices && this._failedCellIndices.length) {
					this.cancelDrawBatch();
					const failedMap = Object.create(null);
					for (let i = 0; i < this._failedCellIndices.length; i++) {
						failedMap[this._failedCellIndices[i]] = true;
					}
					const cells = (this._gridLayout && this._gridLayout.cells) || [];
					const failedCells = cells.filter((c) => !!failedMap[c.index]);
					this._strokes = this._strokes.filter((stroke) => !this.strokeBelongsToFailedCells(stroke, failedMap, failedCells));
					this._activeStroke = null;
					this.hasStrokes = this._strokes.length > 0;
					this._failedCellIndices = [];
					this.renderCanvas({ includeGuides: true });
					return;
				}
				this._failedCellIndices = [];
				this.clear();
			},

			async handleForceSubmit() {
				if (this.isBusy) return;
				this.confirmVisible = false;
				this.confirmDetail = '';
				this.feedbackError = '';
				this._failedCellIndices = [];
				this._freeRectFailed = false;
				if (typeof this.$nextTick === 'function') {
					await new Promise((resolve) => this.$nextTick(resolve));
				}
				if (this._unmounted) return;
				await this.exportAndEmit({ forced: true, result: null });
			},

			exportAndEmit({ forced = false, result = null } = {}) {
				const dpr = this._pixelRatio || 2;
				this.exporting = true;
				// #ifdef H5
				return this.exportWebSignature({ forced, result, dpr });
				// #endif
				// #ifndef H5
				return new Promise((resolve) => {
					this.renderCanvas({
						includeGuides: false,
						onDone: () => {
							setTimeout(() => {
								if (this._unmounted) {
									this.exporting = false;
									resolve();
									return;
								}
								const exportParams = {
									x: 0,
									y: 0,
									width: this.canvasWidth,
									height: this.canvasHeight,
									destWidth: Math.round(this.canvasWidth * dpr),
									destHeight: Math.round(this.canvasHeight * dpr),
									fileType: 'png',
									success: (res) => {
										const filePath = (res && (res.tempFilePath || res.apFilePath)) || '';
										this.exporting = false;
										this.emitSignature(filePath, this.canvasWidth, this.canvasHeight, { dpr, forced, result });
										resolve(filePath);
									},
									fail: (err) => {
										this.exporting = false;
										this.renderCanvas({ includeGuides: true });
										this.$emit('error', { type: 'export_fail', message: '签名生成失败，请重试', raw: err });
										resolve('');
									}
								};
								if (this._isCanvas2D && this._canvasNode) {
									exportParams.canvas = this._canvasNode;
									uni.canvasToTempFilePath(exportParams);
								} else {
									exportParams.canvasId = 'mycanvas';
									uni.canvasToTempFilePath(exportParams, this);
								}
							}, 16);
						}
					});
				});
				// #endif
			},

			// #ifdef H5
			async exportWebSignature({ forced, result, dpr }) {
				const width = this.canvasHeight;
				const height = this.canvasWidth;
				let filePath;
				try {
					// 签名文件沿用顺时针 90° 的纵向坐标，供预览和 PDF 签章使用。
					filePath = exportCanvasPng({ width, height, dpr, rotateClockwise: true, draw: (ctx) => this.drawStrokes(ctx) });
				} catch (err) {
					this.exporting = false;
					this.$emit('error', { type: 'export_fail', message: '签名生成失败，请重试', raw: err });
					return '';
				}
				this.exporting = false;
				this.emitSignature(filePath, width, height, { dpr, forced, result });
				return filePath;
			},
			// #endif

			emitSignature(filePath, width, height, { dpr, forced, result }) {
				this.$emit('confirm', {
					tempFilePath: filePath,
					width,
					height,
					dpr,
					mode: this.isTracingActive ? 'tracing' : 'free',
					forced,
					name: this.targetName,
					result
				});
			}
		}
	};
</script>

<style lang="scss" scoped>
	.sign-page {
		position: relative;
		display: flex;
		flex-direction: row;
		align-items: stretch;
		overflow: hidden;
		background-color: #f4f7fb;
		box-sizing: border-box;
	}

	.tool-bar {
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: space-evenly;
		padding: 20rpx 10rpx;
		box-sizing: border-box;
		background-color: #ffffff;
		border-right: 1rpx solid #e6edf7;
		z-index: 2;
	}

	.tool-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 82rpx;
		height: 168rpx;
		border-radius: 41rpx;
		box-sizing: border-box;
		transition: opacity 0.15s ease;
	}

	.tool-btn--ghost {
		background-color: #eef3fa;
		border: 1rpx solid #d7e2f1;
	}

	.tool-btn--primary {
		height: 216rpx;
		background-color: #3f72c5;
	}

	.tool-btn--disabled {
		opacity: 0.45;
	}

	.tool-btn--pressed {
		opacity: 0.78;
	}

	.rot-text {
		display: inline-block;
		white-space: nowrap;
		transform: rotate(90deg);
	}

	.tool-btn-label {
		font-size: 28rpx;
		font-weight: 500;
		color: #324660;
	}

	.tool-btn-label--primary {
		font-size: 32rpx;
		font-weight: 600;
		color: #ffffff;
	}

	.canvas-stage {
		position: relative;
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 8px;
		background-color: #f4f7fb;
		box-sizing: border-box;
		z-index: 2;
	}

	.sign-canvas {
		border-radius: 16rpx;
		background-color: #ffffff;
		box-shadow: 0 6rpx 24rpx rgba(42, 72, 118, 0.07);
	}

	.sign-warn-bar {
		flex: none;
		position: relative;
		height: 100%;
		background-color: #fdecec;
		border-left: 1rpx solid rgba(207, 19, 34, 0.12);
		box-sizing: border-box;
		overflow: hidden;
		z-index: 2;
	}

	.sign-warn-inner {
		position: absolute;
		top: 50%;
		left: 50%;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		padding: 0 20rpx;
		box-sizing: border-box;
		transform: translate(-50%, -50%) rotate(90deg);
		transform-origin: center center;
		white-space: nowrap;
	}

	.sign-warn-icon {
		position: relative;
		flex: none;
		width: 24rpx;
		height: 24rpx;
		margin-right: 8rpx;
		border: 3rpx solid #cf1322;
		border-radius: 50%;
		box-sizing: border-box;
	}

	.sign-warn-icon::before {
		content: '';
		position: absolute;
		top: 3rpx;
		left: 50%;
		width: 3rpx;
		height: 8rpx;
		border-radius: 2rpx;
		background-color: #cf1322;
		transform: translateX(-50%);
	}

	.sign-warn-icon::after {
		content: '';
		position: absolute;
		bottom: 2rpx;
		left: 50%;
		width: 3rpx;
		height: 3rpx;
		border-radius: 50%;
		background-color: #cf1322;
		transform: translateX(-50%);
	}

	.sign-warn-text {
		flex: none;
		font-size: 22rpx;
		font-weight: 500;
		line-height: 1.2;
		color: #cf1322;
		white-space: nowrap;
	}

	.sign-warn-sep {
		flex: none;
		margin: 0 14rpx;
		font-size: 20rpx;
		color: rgba(207, 19, 34, 0.28);
	}

	.sign-rare-tip {
		flex: none;
		font-size: 22rpx;
		color: #6b7b90;
		white-space: nowrap;
	}

	.sign-rare-link {
		flex: none;
		padding: 6rpx 6rpx;
		font-size: 22rpx;
		font-weight: 600;
		color: #3f72c5;
		white-space: nowrap;
	}

	.sign-canvas--hidden {
		position: fixed;
		left: -9999px;
		top: -9999px;
		pointer-events: none;
	}

	.sign-confirm-mask {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 999;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: rgba(18, 28, 45, 0.48);
	}

	.sign-confirm-dialog {
		width: 620rpx;
		padding: 40rpx 36rpx 34rpx;
		border-radius: 24rpx;
		background-color: #ffffff;
		box-shadow: 0 16rpx 48rpx rgba(15, 30, 56, 0.2);
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.sign-confirm-dialog--landscape {
		transform: rotate(90deg);
		transform-origin: center center;
	}

	.sign-confirm-title {
		font-size: 32rpx;
		font-weight: 600;
		color: #1f2f46;
		line-height: 1.35;
	}

	.sign-confirm-detail {
		margin-top: 14rpx;
		font-size: 25rpx;
		color: #5a6c84;
		line-height: 1.45;
		text-align: center;
	}

	.sign-confirm-warn {
		margin-top: 22rpx;
		width: 100%;
		padding: 18rpx 20rpx;
		border-radius: 14rpx;
		background-color: #fdecec;
		border: 1rpx solid rgba(207, 19, 34, 0.14);
		box-sizing: border-box;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
	}

	.sign-confirm-warn-text {
		font-size: 25rpx;
		font-weight: 600;
		color: #cf1322;
		line-height: 1.4;
	}

	.sign-confirm-actions {
		margin-top: 32rpx;
		width: 100%;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
	}

	.sign-confirm-btn {
		flex: 1;
		height: 80rpx;
		border-radius: 40rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
	}

	.sign-confirm-btn--ghost {
		margin-right: 16rpx;
		background-color: #eef3fa;
		border: 1rpx solid #d7e2f1;
	}

	.sign-confirm-btn--primary {
		margin-left: 16rpx;
		background-color: #3f72c5;
	}

	.sign-confirm-btn-text {
		font-size: 28rpx;
		font-weight: 500;
		color: #324660;
	}

	.sign-confirm-btn-text--primary {
		font-weight: 600;
		color: #ffffff;
	}

	.eval-canvas {
		position: fixed;
		left: 80px;
		top: 20px;
		z-index: 0;
		pointer-events: none;
	}

	/* #ifdef H5 */
	.sign-page--web {
		width: 100%;
		height: calc(100vh - var(--window-top, calc(0 * var(--tracing-px, 1px))) - var(--window-bottom, calc(0 * var(--tracing-px, 1px))));
		height: var(--signing-board-height, calc(100dvh - var(--window-top, calc(0 * var(--tracing-px, 1px))) - var(--window-bottom, calc(0 * var(--tracing-px, 1px)))));
		flex-direction: column;

		.sign-warn-bar {
			order: 0;
			height: auto;
			border-left: 0;
			border-bottom: calc(1 * var(--tracing-px, 1px)) solid #f3d4d7;
		}

		.sign-warn-inner {
			position: static;
			flex-wrap: wrap;
			gap: calc(2 * var(--tracing-px, 1px)) calc(8 * var(--tracing-px, 1px));
			padding: calc(5 * var(--tracing-px, 1px)) calc(10 * var(--tracing-px, 1px));
			transform: none;
		}

		.sign-warn-icon {
			display: none;
		}

		.sign-warn-text,
		.sign-rare-link {
			font-size: calc(13 * var(--tracing-px, 1px));
			line-height: 1.4;
		}

		.sign-warn-text {
			flex: 0 1 auto;
			min-width: 0;
			text-align: center;
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.sign-rare-link {
			padding: calc(4 * var(--tracing-px, 1px)) 0;
			cursor: pointer;
		}

		.canvas-stage {
			order: 1;
			min-height: 0;
			padding: calc(8 * var(--tracing-px, 1px));
		}

		.web-canvas-host {
			width: 100%;
			height: 100%;
			max-height: var(--signing-canvas-max-height, 64vw);
			overflow: hidden;
			border-radius: calc(10 * var(--tracing-px, 1px));
			background: #fff;
			box-shadow: 0 calc(2 * var(--tracing-px, 1px)) calc(10 * var(--tracing-px, 1px)) rgba(42, 72, 118, 0.08);
		}

		.tool-bar {
			order: 2;
			flex-direction: row;
			justify-content: center;
			gap: calc(8 * var(--tracing-px, 1px));
			padding: calc(6 * var(--tracing-px, 1px)) calc(8 * var(--tracing-px, 1px)) max(calc(6 * var(--tracing-px, 1px)), env(safe-area-inset-bottom));
			border-right: 0;
			border-top: calc(1 * var(--tracing-px, 1px)) solid #e6edf7;
		}

		.tool-btn {
			width: min(28%, calc(112 * var(--tracing-px, 1px)));
			height: calc(40 * var(--tracing-px, 1px));
			border-radius: calc(20 * var(--tracing-px, 1px));
			cursor: pointer;
		}

		.rot-text {
			transform: none;
			font-size: calc(15 * var(--tracing-px, 1px));
		}

		.sign-confirm-mask {
			position: absolute;
			padding: calc(8 * var(--tracing-px, 1px));
		}

		.sign-confirm-dialog {
			width: min(100%, calc(400 * var(--tracing-px, 1px)));
			max-height: 100%;
			overflow: auto;
			padding: calc(12 * var(--tracing-px, 1px)) calc(16 * var(--tracing-px, 1px));
			border-radius: calc(12 * var(--tracing-px, 1px));
			transform: none;
		}

		.sign-confirm-title {
			font-size: calc(17 * var(--tracing-px, 1px));
		}

		.sign-confirm-detail,
		.sign-confirm-warn-text {
			font-size: calc(13 * var(--tracing-px, 1px));
		}

		.sign-confirm-detail,
		.sign-confirm-warn,
		.sign-confirm-actions {
			margin-top: calc(8 * var(--tracing-px, 1px));
		}

		.sign-confirm-warn {
			padding: calc(6 * var(--tracing-px, 1px)) calc(8 * var(--tracing-px, 1px));
		}

		.sign-confirm-btn {
			height: calc(38 * var(--tracing-px, 1px));
		}

		.sign-confirm-btn-text {
			font-size: calc(14 * var(--tracing-px, 1px));
		}
	}
	/* #endif */
</style>
