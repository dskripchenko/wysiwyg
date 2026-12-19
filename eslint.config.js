import pluginVue from 'eslint-plugin-vue'
import vueTsEslintConfig from '@vue/eslint-config-typescript'

export default [
  { ignores: ['dist', 'coverage'] },
  ...pluginVue.configs['flat/recommended'],
  ...vueTsEslintConfig(),
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      // Layout, not correctness: the repository has no formatter, and these
      // would rewrite templates that are laid out by hand.
      'vue/max-attributes-per-line': 'off',
      'vue/html-indent': 'off',
    },
  },
]
