import { Component, type ReactNode } from 'react'

/**
 * 出错时不把整棵 React 树卸载掉（否则页面会变成一片白、连返回都点不了），
 * 而是把错误原文显示出来，并留一个「关闭并重试」继续用。
 * 对体验碎但排查很有用：出问题一眼能看到是哪一行炸的。
 */
type Props = { children: ReactNode; label?: string }
type State = { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) {
      return this.props.children
    }
    return (
      <div
        role="alert"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          overflow: 'auto',
          padding: 'calc(var(--android-status-inset, 0px) + 16px) 16px 24px',
          background: '#fff',
          color: '#111',
          font: '12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace',
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>
          {this.props.label ?? '界面'}出错了
        </div>
        <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {String(error.stack || error.message || error)}
        </pre>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          style={{
            marginTop: 16,
            padding: '10px 16px',
            borderRadius: 10,
            border: 0,
            background: '#4d6bfe',
            color: '#fff',
            fontSize: 14,
          }}
        >
          关闭并重试
        </button>
      </div>
    )
  }
}
