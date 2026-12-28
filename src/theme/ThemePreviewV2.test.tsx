import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemePreviewV2 } from './ThemePreviewV2';

describe('ThemePreviewV2', () => {
  it('renders both dark and light theme previews by default and switches modes', () => {
    render(<ThemePreviewV2 />);

    expect(screen.getByLabelText('Dark theme preview')).toBeInTheDocument();
    expect(screen.getByLabelText('Light theme preview')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Dark' }));
    expect(screen.getByLabelText('Dark theme preview')).toBeInTheDocument();
    expect(screen.queryByLabelText('Light theme preview')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Light' }));
    expect(screen.getByLabelText('Light theme preview')).toBeInTheDocument();
    expect(screen.queryByLabelText('Dark theme preview')).not.toBeInTheDocument();
  });
});
