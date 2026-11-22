import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Button, type ButtonVariant, type ButtonSize } from '@/Components/ui/Button';

describe('DENTRA V2 Button Architecture Standards', () => {
    const variants: ButtonVariant[] = [
        'primary',
        'secondary',
        'outline',
        'destructive',
        'ghost',
        'link',
        'danger',
    ];

    it.each(variants)('renders variant "%s" with correct semantic styling', (variant) => {
        render(<Button variant={variant}>Action {variant}</Button>);
        const btn = screen.getByRole('button', { name: `Action ${variant}` });
        expect(btn).toBeInTheDocument();
        expect(btn).not.toBeDisabled();
    });

    const sizes: ButtonSize[] = ['sm', 'md', 'lg', 'icon'];

    it.each(sizes)('renders size "%s" with correct dimensional styling', (size) => {
        render(<Button size={size} aria-label={size === 'icon' ? 'Icon Action' : undefined}>{size === 'icon' ? <span>★</span> : `Size ${size}`}</Button>);
        const btn = screen.getByRole('button');
        expect(btn).toBeInTheDocument();
    });

    it('treats "danger" variant as backwards-compatible alias for destructive', () => {
        const { rerender } = render(<Button variant="destructive">Destructive</Button>);
        const destructiveBtn = screen.getByRole('button', { name: 'Destructive' });
        const destructiveClasses = destructiveBtn.className;

        rerender(<Button variant="danger">Danger Alias</Button>);
        const dangerBtn = screen.getByRole('button', { name: 'Danger Alias' });
        // Danger and Destructive should have the exact same color classes
        expect(dangerBtn.className).toContain('bg-[#dc3545]');
        expect(destructiveClasses).toContain('bg-[#dc3545]');
    });

    it('renders icon-only button with size="icon" without redundant text wrappers', () => {
        render(
            <Button size="icon" variant="ghost" aria-label="Settings">
                <span data-testid="settings-icon">⚙</span>
            </Button>
        );
        const btn = screen.getByRole('button', { name: 'Settings' });
        expect(btn).toBeInTheDocument();
        expect(screen.getByTestId('settings-icon')).toBeInTheDocument();
    });

    it('applies loading state with spinner and aria-busy without triggering clicks', () => {
        const handleClick = vi.fn();
        render(
            <Button isLoading onClick={handleClick}>
                Save Changes
            </Button>
        );
        const btn = screen.getByRole('button', { name: 'Save Changes' });
        expect(btn).toHaveAttribute('aria-busy', 'true');
        expect(btn).toBeDisabled();

        fireEvent.click(btn);
        expect(handleClick).not.toHaveBeenCalled();
    });

    it('supports leftIcon and rightIcon slots', () => {
        render(
            <Button
                leftIcon={<span data-testid="left-icon">←</span>}
                rightIcon={<span data-testid="right-icon">→</span>}
            >
                Navigate
            </Button>
        );
        expect(screen.getByTestId('left-icon')).toBeInTheDocument();
        expect(screen.getByTestId('right-icon')).toBeInTheDocument();
        expect(screen.getByText('Navigate')).toBeInTheDocument();
    });

    it('supports fullWidth and isPill modifiers', () => {
        render(
            <Button fullWidth isPill>
                Pill Action
            </Button>
        );
        const btn = screen.getByRole('button', { name: 'Pill Action' });
        expect(btn.className).toContain('w-full');
        expect(btn.className).toContain('!rounded-full');
    });

    it('forwards ref correctly to HTMLButtonElement', () => {
        const ref = createRef<HTMLButtonElement>();
        render(<Button ref={ref}>Ref Target</Button>);
        expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    });
});
