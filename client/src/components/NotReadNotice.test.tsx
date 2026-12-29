// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import NotReadNotice, { notReadOf } from './NotReadNotice'

afterEach(cleanup)

test('#1525: Nach dem Einlesen steht zuerst, was eingelesen wurde, dann, was fehlt', () => {
  expect(notReadOf('1 Rechnung eingelesen.', null)).toBeNull()
  const notRead = notReadOf('1 Rechnung über 412,80 € eingelesen. Rückgängig im Verlauf.', '3 Zeilen lassen sich nicht einlesen.')
  if (notRead === null) throw new Error('kein Hinweis')
  const { container } = render(<NotReadNotice notRead={notRead} onHide={() => {}} />)
  expect(container.textContent).toMatch(/1 Rechnung über 412,80 € eingelesen\. Rückgängig im Verlauf\..*3 Zeilen lassen sich nicht einlesen\./)
})
