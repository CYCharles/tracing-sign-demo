# 描红手写签名 tracing-sign（分格虚字描红、逐字拼合与重合度审查）

## 介绍

在 `uni-app`（微信小程序、H5、App-Vue）中传入签署人姓名，即可生成带米字格与虚字底模的手写签名画布，支持 **≤3 字横屏全名一次签**、**>3 字竖屏逐字签后自动旋转拼合** 以及 **自由手写** 三种模式。组件默认采用各端系统字体渲染底模，免外部字体包开箱即用；内置判空强拦截、两阶段书写规范与 `64×64` 距离场重合度审查、异常二次确认及按字格定向重签，确认后导出不含底格与底字的纯净透明/白底 PNG 临时文件路径，可直接传给 `uni.uploadFile` 上传归档或合成电子合同 PDF。

H5 的描红底字使用半透明黑色。附带的示例工程仅在描红或自由手写时显示横向签名板，首页和签名预览采用竖版布局。本次发布已在 Chrome 验证书写、旋转和 PNG 导出，并通过微信小程序构建。

## 功能特色

| 功能 | 操作与输出 | 入口 |
| :--- | :--- | :--- |
| 字数自适应分流 | 自动统计有效书写字符（忽略空白与少数民族间隔号 `·`）：`≤3` 字切横屏全名描红，`>3` 字切竖屏逐字描红，无姓名切自由手写 | `<tracing-sign>`、`shouldUseSingleCharSign` |
| 系统字体分格描红 | 直接使用设备系统默认字体渲染描红虚字与离屏比对掩码，零外部字体包体积、零首屏网络等待；支持 `fontFamily` 按需覆盖 | `<tracing-sign-landscape>`、`<tracing-sign-single>` |
| 长姓名逐字拼合导出 | 竖屏正立超大米字格一次写一字，`0ms` 无阻塞切字；末字确认后自动等比缩放、顺时针旋转 `90°` 纵向拼合为整名 PNG | `<tracing-sign-single>`、`composePerCharStrokesForExport` |
| 生僻字兜底切换 | 字库缺字自动回退几何规范度校验不卡死流程，同时提供「生僻字签署入口」一键切换全幅自由手写模式 | `showRareEntry`、`@mode-change` |
| 判空强拦截 | 未写完所有字格（全空、单点误触、`<12px` 微抖、格边擦碰未入格）直接标红对应字格并 Toast 提示，不弹二次确认框 | `findEmptyTracingCells`、`hasCellWriting` |
| 两阶段规范与重合度审查 | 阶段一检查笔画过短、整格涂黑、越界与字形跨度；阶段二执行 `64×64` Chamfer 距离变换评估覆盖率、贴合精度与四象限局部覆盖 | `evaluateSignature`、`evaluateCellTracing` |
| 二次确认与定向重签 | 识别到书写偏离或缺笔时弹出「签名确认提醒」：点击「重签」仅清空未达标字格（保留已写好的达标字格），点击「确认提交」允许放行导出 | 内置二次确认弹窗 |
| 高帧率零 `setData` 书写 | 微信小程序启用 `<canvas type="2d">` 同层渲染与 `getWindowInfo` 新接口；笔迹存于非响应式内存，配 `4px` 防抖采样、二次贝塞尔平滑、跨桥背压门控与最高 `2x` 高清导出 | 全系列签名组件 |

## 适合哪些场景

| 场景 | 建议流程 | 业务取得的结果 |
| :--- | :--- | :--- |
| 电子合同 / 灵活用工实名签署（2~3 字姓名） | 传入实名 `name` → 横屏全名分格描红 → 校验通过或二次确认 | 纯净手写签名 PNG 路径 `tempFilePath` |
| 复姓及少数民族长姓名签署（4~20 字） | 传入如 `欧阳娜娜`、`买买提·艾力` → 竖屏逐字正立描摹 → 自动顺时针旋转 `90°` 拼合 | 与横屏方向完全一致的整名 PNG 路径 |
| 含生僻字 / 异体字实名签署 | 用户点击「生僻字签署入口」切换手动模式（或缺字自动几何兜底） → 自由手写整名 | 跳过模板像素比对后的纯净签名 PNG |
| 大型小程序独立双页面分包架构 | 签署入口调用 `buildSignaturePageUrl(name)` 分流横竖屏页面 → `preloadRule` 预下载分包 | 进页零等待、职责清晰的双签名页体验 |
| 协议回执 / 工单确认无实名签字 | 使用 `<tracing-sign mode="free">` 或 `<tracing-sign-free>` → 自由手写提交 | 固定画幅纯净手写 PNG 路径 |

## 下载与导入

| 接入步骤 | 要做什么 |
| :--- | :--- |
| 1. 导入插件 | 从 DCloud 插件市场导入完整的 `uni_modules/tracing-sign/` 目录到项目根目录。 |
| 2. 自动引入组件 | 插件符合 `uni_modules` 与 `easycom` 规范，无需在页面手动 `import` 或注册 `components`，直接在模板编写 `<tracing-sign>` 即可。 |
| 3. 配置全屏防滚动 | 在 `pages.json` 中为承载签名的页面设置 `"disableScroll": true` 与 `"enablePullDownRefresh": false`，防止手指书写时触发页面上下橡皮筋滚动。 |
| 4. 上传签名结果 | 监听组件的 `@confirm` 事件，将回调参数中的 `tempFilePath` 直接传给 `uni.uploadFile` 完成业务上传与落库。 |

| 模块路径 | 类型 | 用途 |
| :--- | :--- | :--- |
| `uni_modules/tracing-sign/components/tracing-sign/tracing-sign.vue` | Vue 组件 | 统一自适应入口组件（支持 `auto` / `landscape` / `single` / `free`） |
| `uni_modules/tracing-sign/components/tracing-sign-landscape/tracing-sign-landscape.vue` | Vue 组件 | `≤3` 字伪横屏全名分格描红签名板 |
| `uni_modules/tracing-sign/components/tracing-sign-single/tracing-sign-single.vue` | Vue 组件 | `>3` 字竖屏逐字大米字格描红签名板（导出自动拼合） |
| `uni_modules/tracing-sign/components/tracing-sign-free/tracing-sign-free.vue` | Vue 组件 | 轻量自由手写签名板（重写 + 提交） |
| `uni_modules/tracing-sign/js_sdk/route.js` | JS 模块 | 姓名有效字数统计、横竖屏路由分流与多源姓名解析工具 |
| `uni_modules/tracing-sign/js_sdk/tracing.js` | JS 模块 | 姓名清洗、米字格布局、坐标变换、距离场重合度评估与笔迹拼合算法 |
| `uni_modules/tracing-sign/js_sdk/index.js` | JS 模块 | SDK 统一聚合导出入口 |

## 从基础到进阶：按业务模块使用

下列示例可直接放入已注册的 `.vue` 页面运行。请确保签名页在 `pages.json` 中已开启 `"disableScroll": true`。

### 基础示例 · 单组件自适应描红并上传签名（推荐）

将下面内容放入签名页 `.vue` 文件，传入 `signerName` 后组件会自动按字数选择横屏全名描红或竖屏逐字描红，并在确认后上传成片。

```vue
<template>
  <!-- 全屏承载自适应描红签名组件 -->
  <view class="sign-container">
    <tracing-sign
      ref="signBoard"
      :name="signerName"
      mode="auto"
      :submitting="submitting"
      @confirm="handleConfirm"
      @error="handleError"
    />
  </view>
</template>

<script>
export default {
  data() {
    return {
      signerName: '李玉生', // 传入 2~3 字走横屏全名；传入 4 字及以上自动切竖屏逐字
      submitting: false // 上传期间锁定按钮，防止重复点击提交
    };
  },
  onLoad(options) {
    if (options && options.name) {
      this.signerName = decodeURIComponent(options.name); // 接收路由传入的签署人姓名
    }
  },
  methods: {
    handleConfirm(payload) {
      if (this.submitting || !payload.tempFilePath) return;
      this.submitting = true;
      uni.uploadFile({
        url: 'https://example.com/api/member/upload', // 替换为业务实际上传接口
        filePath: payload.tempFilePath, // 直接使用组件导出的纯净 PNG 临时路径
        name: 'file', // 与后端约定的文件字段名一致
        success: (res) => {
          console.log('上传成功，是否二次确认放行：', payload.forced, res.data);
          uni.navigateBack();
        },
        fail: () => {
          // 上传失败留在当前页时，调用 redraw 恢复米字格引导线与虚字底模
          this.$refs.signBoard && this.$refs.signBoard.redraw();
          uni.showToast({ title: '签名上传失败，请检查网络', icon: 'none' });
        },
        complete: () => {
          this.submitting = false;
        }
      });
    },
    handleError(err) {
      uni.showToast({ title: (err && err.message) || '签名生成失败', icon: 'none' });
    }
  }
};
</script>

<style scoped>
.sign-container {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}
</style>
```

### 模块示例代码 · 按签署形态直接选用子组件

| 想让用户怎么签 | 选择的组件或写法 |
| :--- | :--- |
| 由组件根据姓名字数自动切换横屏 / 竖屏逐字 | `<tracing-sign :name="name" mode="auto" />` |
| 固定使用伪横屏一次签完（适合 `≤3` 字姓名） | `<tracing-sign-landscape :name="name" />` |
| 固定使用竖屏大格逐字签完自动拼合（适合 `4~20` 字长姓名） | `<tracing-sign-single :name="name" />` |
| 不校验姓名模板，仅提供空白画布自由手写 | `<tracing-sign-free />` 或 `<tracing-sign mode="free" />` |

```vue
<template>
  <!-- 固定使用竖屏逐字描红组件处理长姓名 -->
  <tracing-sign-single
    ref="singleBoard"
    :name="longName"
    :submitting="submitting"
    @confirm="onSignConfirm"
    @mode-change="onModeChange"
  />
</template>

<script>
export default {
  data() {
    return {
      longName: '买买提·艾力', // 间隔号自动忽略，实际生成 5 个逐字描红大格
      submitting: false
    };
  },
  methods: {
    onSignConfirm({ tempFilePath, forced }) {
      console.log('拼合旋转后的整名图片路径：', tempFilePath, '是否强制提交：', forced);
    },
    onModeChange({ manualMode }) {
      console.log('当前是否处于生僻字自由手写模式：', manualMode);
    }
  }
};
</script>
```

### 模块示例代码 · 双页面分包路由分流与预下载

如果业务希望把「横屏全名签」和「竖屏逐字签」拆成两个独立页面并放在分包中，可使用轻量无依赖的 `js_sdk/route.js` 在跳转前自动分流，并配合 `pages.json` 的 `preloadRule` 消除进页等待。

```js
import { shouldUseSingleCharSign, buildSignaturePageUrl } from '@/uni_modules/tracing-sign/js_sdk/route.js';

export function openUserSignature(signerName) {
  // <= 3 个有效字符跳转 landscapePage，> 3 个有效字符跳转 singlePage
  const url = buildSignaturePageUrl(signerName, {
    from: 'profile',
    maxLandscapeChars: 3,
    landscapePage: '/sign/canvas/canvas',
    singlePage: '/sign/canvas/single'
  });
  console.log('是否启用竖屏逐字签：', shouldUseSingleCharSign(signerName));
  uni.navigateTo({ url });
}
```

对应的 `pages.json` 页面样式与分包预下载配置示例：

```json
{
  "subPackages": [
    {
      "root": "sign",
      "pages": [
        {
          "path": "canvas/canvas",
          "style": {
            "navigationBarTitleText": "协议确认签字",
            "enablePullDownRefresh": false,
            "disableScroll": true
          }
        },
        {
          "path": "canvas/single",
          "style": {
            "navigationBarTitleText": "协议确认签字",
            "enablePullDownRefresh": false,
            "disableScroll": true
          }
        }
      ]
    }
  ],
  "preloadRule": {
    "pages/user/user": {
      "network": "all",
      "packages": ["sign"]
    }
  }
}
```

### 进阶示例 · 调整审查严格度与通过 `ref` 控制画布

支持设置 `reviewMode` 控制前端描红比对宽松度，并可通过 `ref` 在自定义按钮或业务异常分支中操作画布。

```vue
<template>
  <tracing-sign
    ref="signBoard"
    :name="name"
    review-mode="strict"
    ink-color="#111827"
    :stroke-width="5.0"
    warn-text="请完整签名，签名与姓名不一致会审核失败"
    @confirm="onConfirm"
  />
</template>

<script>
export default {
  data() {
    return { name: '张三' };
  },
  methods: {
    resetBoard() {
      this.$refs.signBoard.clear(); // 清空当前全部笔迹并重绘底格
    },
    undoLastStroke() {
      this.$refs.signBoard.undo(); // 撤销上一笔
    },
    triggerSubmit() {
      this.$refs.signBoard.finish(); // 代码主动触发校验与导出
    },
    onConfirm({ tempFilePath, result }) {
      console.log('导出路径：', tempFilePath, '综合评分：', result && result.overallScore);
    }
  }
};
</script>
```

### 进阶示例 · 单独调用姓名解析与字数统计工具

```js
import { countSignatureChars, resolveSignerName } from '@/uni_modules/tracing-sign/js_sdk/route.js';

// 按优先级从路由参数、草稿、实名信息中提取有效姓名
const realName = resolveSignerName({
  queryName: '',
  draftName: '买买提·艾力',
  userName: '默认名'
});

// 统计实际参与描红的字数（自动剔除空白与间隔点，正确识别 CJK 扩展区生僻字代理对）
const charCount = countSignatureChars(realName); // 返回 5
console.log(realName, charCount);
```

## API 用途速查

| 我想做什么 | 推荐组件 / API | 所在模块 |
| :--- | :--- | :--- |
| 一行标签接入自适应描红签名 | `<tracing-sign>` | `components/tracing-sign` |
| 固定渲染 `≤3` 字横屏全名描红板 | `<tracing-sign-landscape>` | `components/tracing-sign-landscape` |
| 固定渲染 `>3` 字竖屏逐字描红板 | `<tracing-sign-single>` | `components/tracing-sign-single` |
| 固定渲染简洁自由手写板 | `<tracing-sign-free>` | `components/tracing-sign-free` |
| 判断姓名字数并生成目标签名页路由 | `countSignatureChars`、`shouldUseSingleCharSign`、`buildSignaturePageUrl` | `js_sdk/route.js` |
| 按优先级合并多来源签署人姓名 | `resolveSignerName` | `js_sdk/route.js` |
| 清洗姓名字符、计算米字格坐标或离线评估笔迹 | `parseTargetName`、`computeGridLayout`、`evaluateSignature` | `js_sdk/tracing.js` |

### 组件配置与事件

#### 统一入口组件 · `<tracing-sign>` Props

| 参数 | 类型 | 必填 | 说明 | 默认值 | 可选参数 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `name` | `String` | 否 | 签署人真实姓名。传入合法姓名自动开启分格虚字描红；为空或含乱码占位符（`?`、`□`、`*`）自动降级为自由手写。 | `''` | — |
| `mode` | `String` | 否 | 签名板工作模式。`auto` 按 `maxLandscapeChars` 自动切换横屏或竖屏逐字。 | `'auto'` | `'auto'` / `'landscape'` / `'single'` / `'free'` |
| `maxLandscapeChars` | `Number` | 否 | `mode="auto"` 时走横屏全名描红的最大有效字数，超出则切换为竖屏逐字描红。 | `3` | 正整数 |
| `reviewMode` | `String` | 否 | 描红重合度审查档位。`weak` 兼顾自然连笔容差；`strict` 严格校验覆盖率与四象限局部笔画，连续失败 3 次自动放宽至 `relaxed`。 | `'weak'` | `'weak'` / `'relaxed'` / `'strict'` |
| `fontFamily` | `String` | 否 | 自定义描红底字与模板比对的 CSS 字体族名；留空使用系统默认字体 `sans-serif`。 | `''` | 有效字体名 |
| `submitting` | `Boolean` | 否 | 外部上传提交中状态，为 `true` 时禁用「确定 / 撤销 / 重写」防止重复提交。 | `false` | `true` / `false` |
| `warnText` | `String` | 否 | 顶部警示栏与异常二次确认弹窗中的红色警示文案。 | `'请完整签名，签名与姓名不一致会审核失败'` | — |
| `confirmTitle` | `String` | 否 | 检测到书写异常时二次确认弹窗标题。 | `'签名确认提醒'` | — |
| `emptyToast` | `String` | 否 | 未写完字格或空白提交时的 Toast 提示语。 | `'请完整签名'` | — |
| `inkColor` | `String` | 否 | 手写笔迹墨色。 | `'#182230'` | 合法颜色值 |
| `strokeWidth` | `Number` | 否 | 手写笔迹线宽（单位 `px`）。传 `0` 时按子模式自动采用最佳线宽（横屏 `4.8`、逐字 `5.2`、自由 `4.2`）。 | `0` | `> 0` 的数值 |
| `showRareEntry` | `Boolean` | 否 | 是否展示「姓名含生僻字无法描红？生僻字签署入口」模式切换链接。 | `true` | `true` / `false` |

#### 独立场景组件差异参数 · `<tracing-sign-landscape>` / `<tracing-sign-single>` / `<tracing-sign-free>`

| 组件 | 特有或差异参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `<tracing-sign-landscape>` | `maxChars` | `Number` | `3` | 单屏分格最大字数（超出自动转自由手写引导框）；其余描红参数同 `<tracing-sign>`，`strokeWidth` 默认 `4.8` |
| `<tracing-sign-single>` | `maxChars` | `Number` | `20` | 逐字描红支持的最大字数；其余描红参数同 `<tracing-sign>`，`strokeWidth` 默认 `5.2` |
| `<tracing-sign-free>` | `submitting`、`inkColor`、`strokeWidth`、`emptyToast` | — | `strokeWidth: 4.2`、`emptyToast: '请先完成签名'` | 纯自由手写组件，无姓名与描红校验参数 |

#### 组件事件 · Events

| 事件名 | 适用组件 | 触发时机 | 回调参数 |
| :--- | :--- | :--- | :--- |
| `@confirm` | 全部组件 | 描红校验通过，或用户在二次确认弹窗点击「确认提交」并成功导出纯净 PNG 后触发 | `ConfirmEventPayload` |
| `@error` | 全部组件 | `uni.canvasToTempFilePath` 导出图片失败时触发 | `ErrorEventPayload` |
| `@clear` | 全部组件 | 用户点击「重写」按钮或调用 `clear()` 清空画布后触发 | 无 |
| `@cancel` | 全部组件 | 与 `@clear` 同步触发，便于兼容旧版页面监听习惯 | 无 |
| `@mode-change` | `<tracing-sign>`、`<tracing-sign-landscape>`、`<tracing-sign-single>` | 用户点击「生僻字签署入口 / 返回描红签署」切换模式时触发 | `{ manualMode: boolean }` |

#### 组件实例方法 · Methods（通过 `ref` 调用）

| 方法名 | 适用组件 | 返回值 | 说明 |
| :--- | :--- | :--- | :--- |
| `clear()` | 全部组件 | `void` | 清空当前画布笔迹、重置异常高亮并重绘引导格 |
| `undo()` | `<tracing-sign>`、`<tracing-sign-landscape>`、`<tracing-sign-single>` | `void` | 撤销当前画布最后一笔并重绘 |
| `finish()` | 全部组件 | `Promise<void> \| void` | 触发判空、书写规范与重合度审查（或逐字页切换下一字）及导出流程 |
| `redraw()` | 全部组件 | `void` | 重新绘制带米字格与虚字引导层的画布（常用于网络上传失败留在当前页时恢复背景引导） |

### 结果与状态字段

#### `ConfirmEventPayload`（`@confirm` 回调对象）

| 字段 | 类型 | 含义 |
| :--- | :--- | :--- |
| `tempFilePath` | `string` | 导出的纯净签名 PNG 本地临时文件路径（H5 端为 DataURL / Blob 路径，小程序与 App 端可直接传给 `uni.uploadFile` 的 `filePath`）。 |
| `width` | `number` | 画布逻辑宽度（`px`）。 |
| `height` | `number` | 画布逻辑高度（`px`）。 |
| `dpr` | `number` | 实际导出像素倍率（限制在 `1 ~ 2` 之间，兼顾印刷清晰度与编码速度）。 |
| `mode` | `string` | 本次导出所属签署模式：`'tracing'`（横屏描红）、`'single_tracing'`（逐字描红拼合）、`'free'`（自由手写）。 |
| `forced` | `boolean` | 是否为前端识别异常后由用户点击「确认提交」强制放行：`false` 为直接达标通过，`true` 为二次确认提交。 |
| `name` | `string` | 当前生效的目标签署姓名（自由手写组件为空字符串 `''`）。 |
| `result` | `SignatureEvalResult \| null` | 横屏模式直接通过时附带的评估详情；强制放行或自由手写组件可能为 `null` 或缺省。 |

#### `ErrorEventPayload`（`@error` 回调对象）

| 字段 | 类型 | 含义 |
| :--- | :--- | :--- |
| `type` | `string` | 错误类型标识，当前固定为 `'export_fail'`。 |
| `message` | `string` | 可直接展示给用户的中文错误说明（如 `'签名生成失败，请重试'`）。 |
| `raw` | `any` | 底层 `uni.canvasToTempFilePath` 返回的原始错误对象。 |

#### `SignatureEvalResult`（`evaluateSignature` 返回对象）

| 字段 | 类型 | 含义 |
| :--- | :--- | :--- |
| `passed` | `boolean` | 整签是否一次性通过校验。 |
| `mode` | `'tracing' \| 'free'` | 实际执行的评估模式。 |
| `status` | `string` | 未通过时的首要状态码（通过时为 `'passed'`）。 |
| `overallScore` | `number` | 整签综合重合度评分（`0 ~ 100`）。 |
| `failedIndex` | `number` | 首个未达标字格索引（全部通过或自由模式为 `-1`）。 |
| `emptyIndices` | `Array<number>` | 尚未有效落笔的空白字格索引列表。 |
| `message` | `string` | 未通过时的中文原因提示（如 `'第3个字「俊」局部笔画缺失，请沿虚字完整描摹'`）。 |
| `cellResults` | `Array<object>` | 每个字格独立的覆盖率 `coverage`、贴合精度 `precision`、最低象限覆盖率 `worstZoneCoverage` 与状态码。 |

#### 枚举值说明

| 类型 | 可选值 |
| :--- | :--- |
| 组件 `mode` | `'auto'` / `'landscape'` / `'single'` / `'free'` |
| 审查档位 `reviewMode` | `'weak'` / `'relaxed'` / `'strict'` |
| 导出模式 `ConfirmEventPayload.mode` | `'tracing'` / `'single_tracing'` / `'free'` |
| 单字评估状态 `CellEvalStatus` | `'empty'` / `'too_short'` / `'smudge'` / `'out_of_bounds'` / `'low_precision'` / `'span_mismatch'` / `'low_quad_coverage'` / `'low_coverage'` / `'fallback_passed'` / `'passed'` |

### JS SDK 接口说明

#### 路由与姓名分流 · `js_sdk/route.js`

| 函数 / 常量 | 参数与返回值 | 说明 |
| :--- | :--- | :--- |
| `LANDSCAPE_SIGN_MAX_CHARS` | `number`（默认 `3`） | 默认横屏全名签署最大字数阈值 |
| `countSignatureChars(rawName)` | `(rawName: string) => number` | 统计剔除空白与间隔点后的有效字符数（支持 CJK 扩展区双字节代理对） |
| `shouldUseSingleCharSign(rawName, maxChars?)` | `(rawName: string, maxChars?: number) => boolean` | 判断姓名是否超过横屏阈值、需要进入竖屏逐字签名 |
| `buildSignaturePageUrl(rawName, options?)` | `(rawName: string, options?: object) => string` | 生成携带 `from` 与 `name` 参数的横屏或竖屏签名页完整跳转路径 |
| `resolveSignerName(sources)` | `(sources: object) => string` | 按 `queryName > serverName > draftName > idCardName > memberInfoName > userName` 优先级返回首个非空姓名 |

#### 描红布局与重合度算法 · `js_sdk/tracing.js`

| 函数 / 常量 | 参数与返回值 | 说明 |
| :--- | :--- | :--- |
| `parseTargetName(rawName, options?)` | `(rawName: string, options?: { maxChars?: number }) => object` | 清洗姓名并判断是否可开启分格描红（识别空白、超长与乱码占位符） |
| `computeGridLayout(width, height, chars, options?)` | `(...) => GridLayout` | 计算伪横屏多字格与自由书写框几何坐标 |
| `computeSingleCharLayout(width, height, char, index?)` | `(...) => SingleLayout` | 计算竖屏单字居中大米字格几何坐标 |
| `composePerCharStrokesForExport(perCharStrokes, sourceCell, targetCells, options?)` | `(...) => { strokes, scale }` | 将逐字正立笔迹等比缩放并可选顺时针旋转 `90°` 拼合到整名导出布局 |
| `findEmptyTracingCells(cells, strokes)` | `(...) => Array<Cell>` | 检测所有尚未产生有效格内笔迹（`<12px`）的字格 |
| `evaluateCellTracing(params)` | `(params: object) => CellResult` | 对单个字格执行两阶段书写规范与 `64×64` 距离场重合度评估 |
| `evaluateSignature(params)` | `(params: object) => SignatureEvalResult` | 对整幅签名执行完整分格或自由模式评估 |

## 审查状态与错误说明

| 状态 / 错误标识 | 发生了什么 | 组件行为与处理建议 |
| :--- | :--- | :--- |
| `empty` | 存在未落笔字格、仅单点误触或格内有效笔迹总长 `< 12px` | **强拦截**：对应字格边框标红并弹出 Toast，不弹二次确认框，需补齐书写 |
| `too_short` | 字格虽有落笔但总笔画长度明显不足 | 触发二次确认弹窗；点「重签」清空该字格重写，点「确认提交」可强制放行 |
| `smudge` | 笔迹面积远超标准字形或整格涂抹涂黑 | 触发二次确认弹窗，提示清晰书写 |
| `out_of_bounds` | 采样点大量超出米字格边界 | 触发二次确认弹窗，提示在米字格内书写 |
| `span_mismatch` | 手写字宽高与虚字底模跨度比例偏差过大（如缩在中心写极小字） | 触发二次确认弹窗，提示贴合虚字大小完整描摹 |
| `low_precision` | 笔道偏离虚字骨架通道过多，未沿底字书写 | 触发二次确认弹窗；若姓名有误或含异体字可点「生僻字签署入口」或确认提交 |
| `low_quad_coverage` | 四象限中某一局部区域覆盖率过低（如左右/上下结构漏写偏旁） | 触发二次确认弹窗，精准拦截写一半漏一半的情况 |
| `low_coverage` | 整体模板骨架覆盖率不足 | 触发二次确认弹窗，提示补全笔画 |
| `fallback_passed` | 设备字库缺该生僻字，但几何跨度、路径长度与填充率合理 | 自动几何兜底通过，不阻塞生僻字用户签署 |
| `export_fail` | 画布生成临时 PNG 文件失败（`@error` 回调） | 组件自动恢复引导层并释放忙碌态；业务提示用户重新点击「确定」即可 |

## 注意事项

### 平台兼容性与渲染机制

| 能力维度 | 微信小程序 (MP-WEIXIN) | 支付宝 / 抖音 / 百度 / QQ / 快手 / 小红书等小程序 | H5 (移动端 & PC 桌面浏览器) | App-Vue (Android / iOS / 鸿蒙) |
| :--- | :--- | :--- | :--- | :--- |
| 主画布渲染引擎 | `<canvas type="2d">` 同层渲染（原生节点直绘，弹窗无层级穿透） | `createCanvasContext` + `#mycanvas` 视口矩形坐标纠偏 + `draw` 超时保底 | HTML5 Canvas（同时支持触屏与 PC 鼠标拖拽手写） | `createCanvasContext` + 背压门控（弹窗弹出时画布自动移出视口防遮挡） |
| 窗口与设备信息读取 | 优先使用 `wx.getWindowInfo` / `wx.getDeviceInfo` | `uni.getWindowInfo` / `uni.getSystemInfoSync` | `uni.getWindowInfo` / `uni.getSystemInfoSync` | `uni.getWindowInfo` / `uni.getSystemInfoSync` |
| 模板掩码采样通道 | 复用 `wx.createOffscreenCanvas` 2D；异常机型降级隐形 `evalCanvas` | `OffscreenCanvas` 或 `evalCanvas` + 采样超时自动切几何兜底 | 复用内存离屏 `<canvas>` 2D 上下文 | 离屏画布 / `evalCanvas` + 几何兜底（定制 ROM 绝不卡死） |
| 导出文件格式与倍率 | PNG 临时路径（`wxfile://...`），最高 `2x` DPR | PNG 临时路径（兼容 `tempFilePath` 与支付宝 `apFilePath`），最高 `2x` DPR | PNG（Base64 / Blob URL），最高 `2x` DPR | PNG 本地临时路径（`_doc/...`），最高 `2x` DPR |
| `nvue` / `uni-app x` | — | — | — | 仅支持 Vue2 / Vue3 `.vue` 页面，不支持 `nvue` 与 `uvue` |

### 接入时常见的问题

| 问题 | 做法 |
| :--- | :--- |
| 手指在画布上写字时整个页面跟着上下晃动？ | 在 `pages.json` 对应签名页面的 `style` 中添加 `"disableScroll": true` 和 `"enablePullDownRefresh": false`。 |
| 开启微信小程序分包优化（`"subPackages": true`）后需要注意什么？ | 若插件仅在某一个分包中使用，页面请直接通过 `easycom` 使用 `<tracing-sign>` 系列组件；如需路由分流只 `import '@/uni_modules/tracing-sign/js_sdk/route.js'`，**切勿在分包页面脚本中直接 `import` `js_sdk/tracing.js`**，以免构建器将组件依赖拆入分包 `vendor.js` 引发加载时序报错。 |
| 为什么横屏页与竖屏逐字页导出的 PNG 方向都是纵向排布？ | 为保持与传统手机竖屏容器伪横屏签章方向 `100%` 兼容，两页导出的整名图像均为顺时针 `90°` 纵向构图：在协议横向预览框展示时，给 `<image>` 加上 `transform: rotate(-90deg)` 即可横向正立显示；服务端合成 PDF 时也可统一按固定角度贴章，无需区分用户是横屏签还是竖屏逐字签。 |
| 接口上传失败后画布上的米字格引导线不见了怎么办？ | 导出纯净签名时组件会先隐去米字格与虚字底模；若上传成功后直接 `navigateBack` 无需额外处理，若上传失败需留在当前页重试，调用一次 `this.$refs.signBoard.redraw()` 即可恢复引导格。 |
| 签署人姓名包含生僻字或少数民族间隔点 `·` 会不会卡死？ | 间隔点 `·•‧・.` 会自动忽略不占空格子；CJK 扩展区汉字按单字正确切分；若系统字库缺失该生僻字，组件会自动启用几何兜底放行，且用户随时可点击「生僻字签署入口」切换手动签署。 |
| 想要替换成自定义楷体或手写体怎么配？ | 先在业务侧通过 `uni.loadFontFace` 加载自定义字体，再把字体族名传给组件的 `:font-family="'YourFontName'"` 属性即可；未加载完成前建议保留默认空字符串使用系统字体以确保零阻塞打开。 |

### 隐私、权限与合规说明

1. **系统权限申请**：本插件无需申请相机、相册、定位、麦克风或通讯录等任何系统敏感权限，仅在组件导出签名时生成应用沙箱内临时 PNG 图片。
2. **数据采集与网络请求**：本插件所有姓名解析、笔画绘制与像素重合度计算均在设备本地内存完成，**不采集任何用户隐私数据，不内置任何外部字体下载或第三方服务器请求**。
3. **广告声明**：无任何形式的广告。
