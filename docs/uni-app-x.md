# 描红手写签名 tracing-sign · uni-app x

为签署页提供整名描红、逐字描红和自由手写。底字由系统字体绘制，Web 端使用半透明黑色描红底稿。描红支持撤销、空格校验、笔迹贴合度检查和定向重签，确认后生成 PNG。

## 接入

将 `uni_modules/tracing-sign` 导入 uni-app x 工程。在 `.uvue` 页面使用 easycom 组件，或通过同一入口切换书写模式。示例以 HBuilderX 5.38 验证 Web 和微信小程序构建。

```html
<template>
  <tracing-sign name="林舟" mode="auto" @confirm="onConfirm" />
</template>

<script lang="js">
export default {
  methods: {
    onConfirm({ tempFilePath }) {
      this.preview = tempFilePath
    }
  },
  data() {
    return { preview: '' }
  }
}
</script>
```

| 模式 | 行为 |
| --- | --- |
| `auto` | 三个有效字符以内整名描红，四至二十个有效字符逐字描红 |
| `landscape` | 使用整名描红画板 |
| `single` | 按姓名顺序逐字书写，确认后拼合 |
| `free` | 在空白画板自由手写 |

同一个组件还可通过 `ref` 调用 `clear()`、`undo()`、`finish()` 和 `redraw()`。监听 `error` 接收导出错误。若调用方需要统计姓名长度，可从插件根目录导入 `countSignatureChars` 与 `MAX_SINGLE_CHARS`。

## 预览与导出

Web 示例仅在书写阶段横向显示画板。旋转屏幕时会保留已写笔迹。示例工程包含页面级横竖屏布局，直接嵌入画板时由接入页面决定整体布局。

`confirm` 返回 `tempFilePath`、`width`、`height`、`dpr`、`mode` 与 `forced`。Web 的 `tempFilePath` 为 PNG Data URL，微信小程序端为临时路径。描红 PNG 沿用顺时针 90° 的签章方向，横向预览时对图片旋转 -90°。独立自由手写模式直接输出画板方向。描红底字和辅助线只用于书写，导出只包含签名笔迹。

## 权限和数据

无需申请系统权限，无广告。姓名、笔迹和模板计算均在本地处理，插件不采集数据，也不向外部服务器发送内容。
