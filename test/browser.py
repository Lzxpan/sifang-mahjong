"""Run with python + Playwright and Chromium, using npm run dev and npm run server."""
from playwright.sync_api import sync_playwright
import shutil,os,re
url=os.getenv('GAME_URL','http://127.0.0.1:3000/')
errors=[]
def open_table(browser,w=1280,h=720):
    page=browser.new_page(viewport={'width':w,'height':h},has_touch=w<900)
    page.set_default_timeout(9000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    page.wait_for_selector('.menu')
    return page
def tap(page,title):
    page.get_by_role('button',name=title,exact=True).first.click()
def press(l):
    l.first.evaluate('e=>e.click()')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
    p=open_table(b,844,390)
    rating=p.locator('.tw-rating')
    assert '避免沉迷' in rating.inner_text() and '不得利用本遊戲賭博或從事違法行為' in rating.inner_text()
    assert rating.get_by_alt_text('輔導十五歲級').evaluate('img=>img.naturalWidth>0 && img.width>=45 && img.height>=45')
    tap(p,'角色')
    for i in range(30):
        press(p.locator('.faces button').nth(i))
        assert p.locator('.collection h3').inner_text()
    tap(p,'選用角色')
    tap(p,'電腦對戰')
    tap(p,'更換下家')
    press(p.locator('.faces button').nth(7))
    tap(p,'選用角色')
    p.get_by_text('高級').click()
    assert p.locator('.pos1 .badge b').inner_text()=='沙賈汗'
    assert p.locator('.hand button').count()==17
    assert rating.count()==0
    for d in range(10):
        tap(p,'設定');tap(p,'更換牌桌')
        tap(p,'牌桌風格')
        press(p.locator('.desks button').nth(d))
        tap(p,'麻將牌組')
        for s in range(10):
            press(p.locator('.desks button').nth(s))
            p.wait_for_function("([d,s])=>JSON.parse(localStorage.getItem('sifang-prefs')).desk===d&&JSON.parse(localStorage.getItem('sifang-prefs')).skin===s",arg=[d,s])
            assert p.evaluate("""()=>{const a=[...document.querySelectorAll('.hand button')].map(n=>n.getBoundingClientRect());return a.length===17&&a.every((r,i)=>r.bottom<=innerHeight&&r.right<=innerWidth&&r.width>24&&(!i||r.left>=a[i-1].right-.1))}""")
        tap(p,'關閉')
    print('30 portraits and 100 desk/skin combinations, 844x390 hand fit',flush=True)
    p.locator('.hand button').first.click()
    p.locator('.hand button').first.click()
    assert p.locator('.pos0 .river .tile').count()==1
    p.set_viewport_size({'width':390,'height':844})
    p.locator('.controls button').last.click()
    tap(p,'確認離開')
    tap(p,'好友開桌');tap(p,'建立好友房')
    title=p.locator('.waiting h2').inner_text()
    code=re.search(r'\d{6}',title)[0]
    pages=[p]
    for i in range(3):
        c=open_table(b)
        tap(c,'好友開桌')
        c.get_by_label('房號').fill(code)
        tap(c,'加入房間')
        c.wait_for_selector('.waiting')
        pages.append(c)
    tap(p,'開始・空位補電腦')
    for page in pages:
        page.wait_for_selector('.hand')
        assert page.locator('.rack .tile:not(.back)').count()==0
    pages[2].reload()
    pages[2].wait_for_selector('.hand')
    for step in range(160):
        if p.locator('.settle').count():break
        for page in pages:
            act=page.locator('.actions button')
            if act.count():
                win=act.filter(has_text=re.compile('自摸|胡'))
                if win.count():press(win)
                elif act.filter(has_text='過').count():press(act.filter(has_text='過'))
            if page.locator('.hand button:enabled').count():
                tile=page.locator('.hand button:enabled').first
                tile.evaluate('e=>{e.click();setTimeout(()=>e.click(),40)}')
                page.wait_for_timeout(100)
                break
        p.wait_for_timeout(45)
    for page in pages:page.wait_for_selector('.settle')
    print('4 isolated browsers, rejoin and hand result',p.locator('.settle h2').inner_text(),flush=True)
    assert not errors,errors
    b.close()
