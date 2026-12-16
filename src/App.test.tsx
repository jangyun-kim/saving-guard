import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from '@/App'
import { PrivacyProvider } from '@/ui/privacy'

test('renders the app title', () => {
  render(<PrivacyProvider><App /></PrivacyProvider>)
  expect(screen.getByText('자산관리')).toBeInTheDocument()
})

test('N key on 홈 switches to 거래 and focuses the amount field', async () => {
  render(<PrivacyProvider><App /></PrivacyProvider>)
  fireEvent.keyDown(window, { key: 'ㅜ', code: 'KeyN' })
  const amount = await screen.findByLabelText('금액')
  await waitFor(() => expect(amount).toHaveFocus())
  expect(screen.getByRole('button', { name: '거래' })).toHaveAttribute('aria-current', 'page')
})
