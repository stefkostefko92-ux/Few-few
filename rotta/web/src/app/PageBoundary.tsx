import { Component, type ReactNode } from 'react';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';

/**
 * Страница, която не се зарежда: след нова версия старите файлове на страниците ги няма и таб, отворен преди
 * деплоя, не може да изтегли следващата. Вместо бял екран — съобщение и „Ricarica“; друга страница (нов
 * `resetKey`) започва начисто.
 */
interface Props {
  resetKey: string;
  onReload?: () => void;
  children: ReactNode;
}

interface State {
  failed: boolean;
  key: string;
}

export class PageBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return <PageFailed onReload={this.props.onReload ?? (() => window.location.reload())} />;
  }
}

function PageFailed({ onReload }: { onReload: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-3"
    >
      <p className="text-[14px] text-danger">{t('common.pageFailed')}</p>
      <Button small onClick={onReload}>
        {t('common.reload')}
      </Button>
    </div>
  );
}
