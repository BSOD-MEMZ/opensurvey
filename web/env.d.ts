/// <reference types="vite/client" />
/* unplugin-icons 的 `~icons/...` 虚拟模块类型声明。
   没有这一行时 tsc 会把 `import IconX from '~icons/lucide/x'` 判成 TS2307
   （运行/构建是好的，只是类型层面不认识这个模块）。 */
/// <reference types="unplugin-icons/types/vue" />
