import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('CloakNote App', () => {
  it('renders the Swiss Editorial workspace with seeded TinyBase notes and PII detection', async () => {
    render(<App />);

    expect(screen.getByText('CloakNote')).toBeInTheDocument();
    expect(
      await screen.findByText('Payments Webhook Incident — Postmortem Draft'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Shield Locally → Escalate to Cloud/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Synthesize All 3 Notes/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sensitive tokens detected locally/i)).toBeInTheDocument();
  });
});
