import unittest
from unittest.mock import AsyncMock
from account_check import classify, inspect_account

class AccountChecks(unittest.IsolatedAsyncioTestCase):
    def test_evidence_is_conservative(self):
        self.assertEqual(classify('x', 'https://x.com/home', {})['state'], 'unknown')
        self.assertEqual(classify('x', 'https://x.com/i/flow/login', {'authenticated': True})['state'], 'login_required')
        self.assertEqual(classify('x', 'https://x.com/home', {'authenticated': True, 'challenge': True})['state'], 'login_required')
        self.assertEqual(classify('x', 'https://other.test/home', {'authenticated': True})['state'], 'unknown')
        result = classify('x', 'https://x.com/home', {'authenticated': True, 'identity': '/my-account'})
        self.assertEqual(result['identity'], '/my-account')
        self.assertEqual(result['state'], 'available')

    async def test_checks_home_and_closes_without_publishing(self):
        page = AsyncMock()
        page.url = 'https://x.com/home'
        page.evaluate.return_value = {'authenticated': True}
        context = AsyncMock()
        context.pages = [page]
        publisher = AsyncMock()
        publisher.launch.return_value = context
        result = await inspect_account(publisher, {'platform': 'x'})
        self.assertEqual(result['check']['state'], 'available')
        self.assertEqual(page.goto.call_args.args[0], 'https://x.com/home')
        page.click.assert_not_called()
        publisher.save_session.assert_not_called()
        context.close.assert_awaited_once()

    async def test_navigation_failure_closes_browser(self):
        context = AsyncMock()
        page = AsyncMock()
        page.goto.side_effect = RuntimeError('offline')
        context.pages = [page]
        publisher = AsyncMock()
        publisher.launch.return_value = context
        with self.assertRaises(RuntimeError):
            await inspect_account(publisher, {'platform': 'x'})
        context.close.assert_awaited_once()
