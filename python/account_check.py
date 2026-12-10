"""Read-only account health evidence. Never opens a composer or submits a post."""
from urllib.parse import urlsplit

HOME_URLS = {'x': 'https://x.com/home', 'instagram': 'https://www.instagram.com/',
             'pinterest': 'https://www.pinterest.com/', 'tiktok': 'https://www.tiktok.com/',
             'facebook': 'https://www.facebook.com/', 'bluesky': 'https://bsky.app/'}

EVIDENCE = r"""platform => {
  const visible = e => !!e && !!(e.getBoundingClientRect().width && e.getBoundingClientRect().height);
  const selectors = {
    x: ['[data-testid="SideNav_AccountSwitcher_Button"]', 'a[data-testid="AppTabBar_Profile_Link"]'],
    instagram: ['a[href="/accounts/edit/"]', 'a:has(svg[aria-label="Profile"])', 'a:has(svg[aria-label="个人主页"])'],
    pinterest: ['[data-test-id="header-profile"]', '[data-test-id="header-profile-link"]'],
    tiktok: ['[data-e2e="profile-icon"]', 'a[data-e2e="nav-profile"]'],
    facebook: ['[role="button"][aria-label="Your profile"]', '[role="button"][aria-label="你的个人主页"]'],
    bluesky: ['[data-testid="viewHeaderDrawerBtn"]', '[data-testid="bottomBarProfileBtn"]']
  };
  const elements = (selectors[platform] || []).flatMap(s => Array.from(document.querySelectorAll(s))).filter(visible);
  const profile = elements.find(e => e.tagName === 'A' && e.getAttribute('href'));
  let identity;
  if (profile) {
    const url = new URL(profile.href, location.href);
    if (url.origin === location.origin && !/accounts|settings|edit/.test(url.pathname)) identity = url.pathname;
  }
  const login = Array.from(document.querySelectorAll('input[type="password"],form[action*="login"]')).some(visible);
  const challenge = Array.from(document.querySelectorAll('iframe[src*="captcha"],iframe[src*="challenge"],#captcha_container')).some(visible);
  return {authenticated: elements.length > 0, identity, login, challenge};
}"""

def classify(platform, url, evidence):
    current, home = urlsplit(url), urlsplit(HOME_URLS[platform])
    if current.hostname != home.hostname:
        return {'state': 'unknown', 'message': '检查页面跳转到其他站点，请人工核对'}
    if any(p in current.path for p in ('/login', '/challenge', '/checkpoint', '/i/flow')) or evidence.get('challenge') or evidence.get('login'):
        return {'state': 'login_required', 'message': '需要重新登录或完成平台验证'}
    if evidence.get('authenticated'):
        result = {'state': 'available', 'message': '检测到已登录的账号控件；发布权限仍需在提交时检查'}
        if evidence.get('identity'):
            result['identity'] = evidence['identity'][:200]
        return result
    return {'state': 'unknown', 'message': '未找到明确的登录证据，请打开账号页面核对'}

async def inspect_account(publisher, request):
    context = await publisher.launch(request)
    try:
        page = context.pages[0] if context.pages else await context.new_page()
        await page.goto(HOME_URLS[request['platform']], wait_until='domcontentloaded', timeout=30000)
        # SPA navigation may not be ready at DOMContentLoaded. Bound the wait,
        # then keep inconclusive evidence unknown rather than assuming success.
        for _ in range(8):
            evidence = await page.evaluate(EVIDENCE, request['platform'])
            result = classify(request['platform'], page.url, evidence)
            if result['state'] != 'unknown':
                break
            await page.wait_for_timeout(500)
        return {'state': 'opened', 'check': result}
    finally:
        await context.close()
