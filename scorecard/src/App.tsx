import { MotionConfig } from 'motion/react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/src/components/ui/tooltip';
import { TlScorecardPage } from '@/src/pages/TlScorecardPage';

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={200}>
        <TlScorecardPage />
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast:
                'border border-slate-200 bg-white text-slate-900 shadow-lg font-sans',
              description: 'text-slate-500 text-xs',
              actionButton:
                'bg-slate-900 text-white hover:bg-slate-800 text-xs font-medium',
            },
          }}
        />
      </TooltipProvider>
    </MotionConfig>
  );
}
