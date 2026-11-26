<template>
  <div :class="['module-err-tip', !!msg ? 'show' : '']">
    <p class="tip-text">
      <i-lucide-info class="err-icon" aria-hidden="true" />
      <span class="err-msg">{{ msg }}</span>
    </p>
  </div>
</template>
<script>
export default {
  name: 'ErrorTip',
  data() {
    return {}
  },
  props: {
    msg: String
  },
  methods: {}
}
</script>
<style lang="scss" scoped>
.module-err-tip {
  color: $error-color;
  padding: 0 0.4rem;
  position: relative;
  overflow: hidden;

  .tip-text {
    width: 100%;
    font-size: 0.22rem;
    line-height: 0.3rem;
    padding: 0.16rem 0 0.2rem 0;
  }

  .err-icon {
    width: 0.2rem;
    height: 0.2rem;
    margin-right: 0.1rem;
    color: $error-color;
    vertical-align: -0.03rem;
  }

  &:not(.show) {
    transition: all 0.3s ease-in-out;

    display: block;
    opacity: 0;
    height: 0;

    .err-icon {
      display: none;
    }
  }

  &.show {
    display: block;
    opacity: 1;
    min-height: 0.4rem;
    transition: all 0.3s ease-in-out;
  }
}
</style>
