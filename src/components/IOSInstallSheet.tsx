import { PlusSquare, Share, X } from 'lucide-react';

interface IOSInstallSheetProps {
  open: boolean;
  onClose: () => void;
}

export function IOSInstallSheet({ open, onClose }: IOSInstallSheetProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white/95 backdrop-blur-xl text-slate-900 shadow-2xl px-6 pt-3 pb-safe sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="ios-install-title" className="font-display text-xl font-semibold tracking-tight text-slate-900">
              Add to Home Screen
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Play Echo Loop full-screen like a native iPhone app.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-5 space-y-4 border-t border-slate-200/80 pt-5 text-sm text-slate-700">
          <li className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
              <Share className="h-4 w-4" />
            </span>
            <span>
              Tap the <strong className="font-semibold text-slate-900">Share</strong> button in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
              <PlusSquare className="h-4 w-4" />
            </span>
            <span>
              Scroll down and choose <strong className="font-semibold text-slate-900">Add to Home Screen</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-slate-900 text-sm font-semibold text-white transition-transform duration-150 hover:bg-slate-800 active:scale-[0.98] whitespace-nowrap"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
