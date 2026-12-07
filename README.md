# 描红签名示例

用 HBuilderX 打开本目录，运行到浏览器或微信开发者工具。示例使用 uni-app Vue 2，组件由 easycom 自动注册。微信真机调试时，在 `manifest.json` 中填写自己的小程序 AppID。

## 体验签名

- 在首页输入姓名，或点选「林舟」「欧阳明月」。点「开始描红」，三个有效字符以内进入整名描红，长姓名进入逐字描红。
- 点「自由手写」可打开空白画布。签名完成后，示例使用 `confirm` 返回的 `tempFilePath` 在当前页预览 PNG。点「重新签名」可再次体验。
- 姓名、笔迹和导出结果只用于本地演示。预览使用临时图片路径。

## 接入与发布

本项目包含 uni-app Vue 2 示例。运行 `python scripts/package-uni-app-x.py` 可在 `unpackage/uni-app-x-release/` 生成单独的 uni-app x 插件包、完整示例工程和使用说明。示例使用 HBuilderX 5.38 构建 Web 与微信小程序。付费包的普通授权价为 10 元，源码授权价为 50 元，具体接入方式见 [uni-app x 使用说明](docs/uni-app-x.md)。


组件源码、使用文档、插件清单和更新日志在 [uni_modules/tracing-sign](uni_modules/tracing-sign/) 下。演示入口在 [pages/index/index.vue](pages/index/index.vue)，签名事件处理在 [pages/sign/sign.vue](pages/sign/sign.vue)。

在 HBuilderX 中右键 `uni_modules/tracing-sign`，通过插件发布菜单上传组件。需要提供示例工程时使用本项目，源码包可排除 `unpackage/` 编译产物。[DCloud uni_modules 规范](https://uniapp.dcloud.net.cn/plugin/uni_modules.html)
