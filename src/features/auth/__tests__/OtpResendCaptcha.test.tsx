/**
 * Regression: "Resend code" must carry a FRESH Turnstile token (board incident
 * ScoutCopilot:107cb10:otp-resend-has-no-fresh-captcha).
 *
 * The first OTP send spends the single-use token and resets it to null, then the email form
 * (and the only widget on it) unmounts. Without a widget on the verification step, the resend
 * went out with no token, and once CAPTCHA is enforced every resend is rejected.
 *
 * The mocked widget mints a distinct token each time it mounts, exactly like a real managed
 * Turnstile solving on render, so the test sees which widget a token came from.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../../i18n'
import { LoginPage } from '../LoginPage'
import { SignupPage } from '../SignupPage'

const { sendLoginOtp, sendOtp, widget } = vi.hoisted(() => ({
  sendLoginOtp: vi.fn().mockResolvedValue(undefined),
  sendOtp: vi.fn().mockResolvedValue(undefined),
  widget: { minted: 0 },
}))

vi.mock('../useAuth', () => ({
  useAuth: () => ({
    signInWithPassword: vi.fn(),
    sendLoginOtp,
    sendOtp,
    verifyOtp: vi.fn(),
    completeProfile: vi.fn(),
    hasCompletedProfile: false,
  }),
}))

vi.mock('../../waitlist/config', () => ({ REGISTRATIONS_OPEN: true }))

vi.mock('../../../components/shared/LocalizedLink', () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode } & Record<string, unknown>) => <a href={to} {...props}>{children}</a>,
  useLocalizedNavigate: () => vi.fn(),
}))

vi.mock('../../../components/auth/AuthLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock('../../../components/auth/OtpInput', () => ({
  default: () => <input data-testid="otp-input" />,
}))

vi.mock('../../../components/auth/ResendTimer', () => ({
  default: ({ onResend }: { onResend: () => void }) => <button type="button" onClick={onResend}>resend-now</button>,
}))

vi.mock('../../../components/auth/TurnstileWidget', async () => {
  const React = await vi.importActual<typeof import('react')>('react')
  const Widget = React.forwardRef<{ reset: () => void }, { onToken: (t: string | null) => void }>(({ onToken }, ref) => {
    React.useImperativeHandle(ref, () => ({ reset: () => onToken(null) }), [onToken])
    React.useEffect(() => { onToken(`tok-${++widget.minted}`) }, [onToken])
    return null
  })
  return { default: Widget }
})

const wrap = (ui: React.ReactElement) => render(
  <BrowserRouter>
    <HelmetProvider>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </HelmetProvider>
  </BrowserRouter>,
)

describe('OTP resend carries a fresh CAPTCHA token', () => {
  beforeEach(() => { sendLoginOtp.mockClear(); sendOtp.mockClear() })

  it('login: the resend token is present and is not the one the first send spent', async () => {
    const { container } = wrap(<LoginPage />)
    fireEvent.click(screen.getAllByRole('tab')[1])
    const email = container.querySelector<HTMLInputElement>('#code-email')!
    fireEvent.change(email, { target: { value: 'someone@example.test' } })
    const mintedBeforeSend = widget.minted
    fireEvent.submit(email.closest('form')!)

    const resend = await screen.findByText('resend-now')
    // The real ResendTimer only enables after a cooldown; wait the equivalent here, i.e. until
    // a widget mounted after the first send has minted. Without the fix none ever does.
    await waitFor(() => expect(widget.minted).toBeGreaterThan(mintedBeforeSend)).catch(() => {})
    fireEvent.click(resend)

    await waitFor(() => expect(sendLoginOtp).toHaveBeenCalledTimes(2))
    const first = sendLoginOtp.mock.calls[0][1]
    const second = sendLoginOtp.mock.calls[1][1]
    expect(first).toMatch(/^tok-/)
    expect(second).toMatch(/^tok-/)
    expect(second).not.toBe(first)
  })

  it('signup: the resend token is present and is not the one the first send spent', async () => {
    const { container } = wrap(<SignupPage />)
    const email = container.querySelector<HTMLInputElement>('#signup-email')!
    fireEvent.change(email, { target: { value: 'someone@example.test' } })
    const mintedBeforeSend = widget.minted
    fireEvent.submit(email.closest('form')!)

    const resend = await screen.findByText('resend-now')
    // The real ResendTimer only enables after a cooldown; wait the equivalent here, i.e. until
    // a widget mounted after the first send has minted. Without the fix none ever does.
    await waitFor(() => expect(widget.minted).toBeGreaterThan(mintedBeforeSend)).catch(() => {})
    fireEvent.click(resend)

    await waitFor(() => expect(sendOtp).toHaveBeenCalledTimes(2))
    const first = sendOtp.mock.calls[0][1]
    const second = sendOtp.mock.calls[1][1]
    expect(first).toMatch(/^tok-/)
    expect(second).toMatch(/^tok-/)
    expect(second).not.toBe(first)
  })
})
