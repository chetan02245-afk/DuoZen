import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: Array<string | undefined | null | false>) {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-xl text-xs font-semibold transition focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-[#9d4edd] text-white hover:bg-[#8a3fd0] px-4 py-2.5',
        outline: 'border border-white/15 bg-white/5 text-[#e0def4] hover:bg-white/10 px-4 py-2.5',
        destructive: 'bg-rose-600 text-white hover:bg-rose-700 px-3 py-1.5',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant }), className)} {...props} />;
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[#c77dff]/20 bg-[#1a1a2e] p-5 shadow-xl',
        className
      )}
      {...props}
    />
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-xl border border-white/15 bg-[#0f0f15] px-3.5 py-2.5 text-sm text-[#e0def4] outline-none focus:border-[#c77dff]',
        className
      )}
      {...props}
    />
  );
}

export function Badge({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full bg-[#9d4edd]/20 px-2.5 py-0.5 text-[11px] font-medium text-[#c77dff]',
        className
      )}
      {...props}
    />
  );
}
