import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'K-Translate 轻译',
    short_name: 'K-Translate',
    description: '基于自定义 OpenAI 兼容大模型的轻量级网页双语与图片翻译插件',
    version: '0.1.0',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    permissions: ['storage', 'contextMenus', 'activeTab'],
    host_permissions: ['<all_urls>'],
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
    commands: {
      'toggle-translation': {
        suggested_key: {
          default: 'Alt+T',
        },
        description: '切换当前网页双语翻译',
      },
    },
  },
});
