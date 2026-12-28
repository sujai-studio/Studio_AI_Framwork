import { Bot, Cpu, Database, Sparkles, Wrench } from 'lucide-react';
import type { ReactElement } from 'react';
import type { ManifestType } from '../registry';

interface DockIconProps {
  readonly name: ManifestType;
}

export function DockIcon({ name }: DockIconProps): ReactElement {
  switch (name) {
    case 'tools':
      return <Wrench size={18} strokeWidth={1.75} aria-hidden="true" />;
    case 'agents':
      return <Bot size={18} strokeWidth={1.75} aria-hidden="true" />;
    case 'features':
      return <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" />;
    case 'models':
      return <Cpu size={18} strokeWidth={1.75} aria-hidden="true" />;
    case 'memory':
      return <Database size={18} strokeWidth={1.75} aria-hidden="true" />;
  }
}
