/**
 * @vitest-environment jsdom
 */

import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AddressDisplay, ChainBadge } from '../AddressDisplay';

describe('AddressDisplay', () => {
  const TEST_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  afterEach(() => {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('should render truncated address by default', () => {
    render(<AddressDisplay address={TEST_ADDRESS} />);
    // slice(0,10)...slice(-8)
    expect(screen.getByText('0x12345678...12345678')).toHaveClass('truncate');
  });

  it('should render full address when truncate is false', () => {
    render(<AddressDisplay address={TEST_ADDRESS} truncate={false} />);
    const full = screen.getByText(TEST_ADDRESS);
    expect(full).not.toHaveClass('truncate');
    expect(full).toHaveClass('break-all', 'select-all');
  });

  it('identifies the network and index and copies the full receive address', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<AddressDisplay address={TEST_ADDRESS} chain="USDC_BASE" label="Index 1" truncate={false} />);
    const copy = screen.getByRole('button', { name: 'Copy USDC BASE address, Index 1' });
    expect(copy).toHaveAttribute('type', 'button');
    fireEvent.click(copy);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(TEST_ADDRESS);
  });

  it('reveals the entire address for manual copying when clipboard access is missing', async () => {
    Object.assign(navigator, { clipboard: undefined });
    render(<AddressDisplay address={TEST_ADDRESS} />);
    fireEvent.click(screen.getByText('Copy'));
    expect(await screen.findByRole('status')).toHaveTextContent(/copy it manually/i);
    expect(screen.getByText(TEST_ADDRESS)).toHaveClass('break-all', 'select-all');
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('allows a retry after clipboard access is denied', async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('Denied')).mockResolvedValueOnce(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<AddressDisplay address={TEST_ADDRESS} truncate={false} />);
    fireEvent.click(screen.getByText('Copy'));
    expect(await screen.findByText(/copy it manually/i)).toBeInTheDocument();
    expect(screen.getByText(TEST_ADDRESS)).toBeVisible();
    fireEvent.click(screen.getByText('Copy'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(screen.queryByText(/copy it manually/i)).toBeNull();
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('does not report a pending copy as successful for another address', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    Object.assign(navigator, { clipboard: { writeText: () => pending } });
    const { rerender } = render(<AddressDisplay address={TEST_ADDRESS} />);
    fireEvent.click(screen.getByText('Copy'));
    rerender(<AddressDisplay address="another-address" />);
    await act(async () => { finish(); });
    expect(screen.getByText('Copy')).toBeEnabled();
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('should show chain badge when chain is provided', () => {
    render(<AddressDisplay address={TEST_ADDRESS} chain="ETH" />);
    expect(screen.getByText('ETH')).toBeInTheDocument();
  });

  it('should show label when provided', () => {
    render(<AddressDisplay address={TEST_ADDRESS} label="Primary" />);
    expect(screen.getByText('Primary')).toBeInTheDocument();
  });

  it('should copy address on click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<AddressDisplay address={TEST_ADDRESS} />);
    fireEvent.click(screen.getByText('Copy'));

    expect(writeText).toHaveBeenCalledWith(TEST_ADDRESS);
  });

  it('should show "Copied" after clicking copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<AddressDisplay address={TEST_ADDRESS} />);
    fireEvent.click(screen.getByText('Copy'));

    await waitFor(() => {
      expect(screen.getByText('Copied')).toBeInTheDocument();
    });
  });
});

describe('ChainBadge', () => {
  it('should render chain name', () => {
    render(<ChainBadge chain="BTC" />);
    expect(screen.getByText('BTC')).toBeInTheDocument();
  });

  it('should replace underscore with space for token chains', () => {
    render(<ChainBadge chain="USDC_ETH" />);
    expect(screen.getByText('USDC ETH')).toBeInTheDocument();
  });

  it('should apply different colors for different chains', () => {
    const { container: btcContainer } = render(<ChainBadge chain="BTC" />);
    const { container: ethContainer } = render(<ChainBadge chain="ETH" />);

    const btcBadge = btcContainer.querySelector('span');
    const ethBadge = ethContainer.querySelector('span');

    expect(btcBadge?.className).toContain('orange');
    expect(ethBadge?.className).toContain('blue');
  });
});
