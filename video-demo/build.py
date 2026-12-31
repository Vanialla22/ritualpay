#!/usr/bin/env python3
import os, math, textwrap, subprocess, json
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT=os.path.expanduser('~/workspace/ritualpay-zama/video-demo')
SHOTS=os.path.expanduser('~/workspace/ritualpay-zama/frontend/screenshots')
W,H,FPS=1280,720,12
TOTAL=178.0; INTRO=1.5; NARR=174.6
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FONT_R='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
CJK='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
def F(p,s): return ImageFont.truetype(p,s)

# title, shot, pose, EN sub, ZH sub, ID words (for timing)
scenes=[
("RitualPay","demo-01-dashboard.png",0,"Hi, I'm Vanilla. This is RitualPay — confidential payroll for AI agents. Salaries run onchain, but amounts stay locked from the public.","大家好，我是 Vanilla。这是 RitualPay——为 AI 智能体打造的保密工资系统。工资在链上发放，但金额对公众保密。",23),
("The Problem","demo-01-dashboard.png",2,"On a normal blockchain, everyone can see who gets paid how much. Salary data is sensitive, so privacy is a necessity, not a bonus.","在普通区块链上，所有人都能看到谁拿了多少工资。工资数据很敏感，所以隐私是必需品，不是附加功能。",28),
("Powered by Zama FHE","demo-01-dashboard.png",1,"RitualPay runs on BNB Smart Chain testnet with Zama FHE. Amounts are encrypted first, and the contract still computes without revealing them.","RitualPay 运行在 BNB Smart Chain 测试网，使用 Zama FHE。金额先加密，合约仍可计算，却不会泄露数字。",26),
("Live Dashboard","demo-02-connected.png",1,"We start at the dashboard. Network status, contract and payment count are read live from chain — real testnet data you can verify.","我们从仪表盘开始。网络状态、合约和付款次数都直接从链上读取——是可验证的真实测试网数据。",26),
("Connect Wallet","demo-02-connected.png",2,"The employer connects a wallet. That wallet owns the payroll, signs transactions, and is the one allowed to decrypt the balance.","雇主连接钱包。这个钱包拥有工资系统、签署交易，也是唯一有权解密余额的人。",22),
("Deploy Your Own","demo-03-deployed.png",1,"Then the employer deploys their own RitualPay. Every team gets its own payroll contract, not a shared one.","然后雇主部署自己的 RitualPay。每个团队都有自己的工资合约，而不是共用别人的。",20),
("Wrap to cUSDCMock","demo-04-wrapped.png",2,"Mock tokens are wrapped into cUSDCMock, a confidential ERC-7984 token. From here, balances and transfers move encrypted.","模拟代币被封装成 cUSDCMock，一种保密的 ERC-7984 代币。从这里开始，余额和转账都以加密形式进行。",20),
("Encrypted Salary Cap","demo-05-cap.png",1,"The employer sets a salary cap — 500 in this demo. The cap is encrypted too, and FHE compares salary to cap without seeing either number.","雇主设定工资上限——本演示中为 500。上限同样加密，FHE 在看不到数字的情况下完成比较。",24),
("Pay 250 — Encrypted","demo-06-paid.png",1,"Now we pay an agent 250. The transaction is onchain and the payment count rises, but the public only sees an encrypted handle.","现在我们向智能体支付 250。交易已上链，付款次数增加，但公众只能看到加密句柄，看不到金额。",26),
("Over Cap 900 → 0","demo-07-overcap.png",2,"Then we try paying 900, above the 500 cap. It settles as zero. No error, no leak — the contract quietly refuses the excess.","接着我们尝试支付 900，超过 500 上限。结果结算为零。没有报错，没有泄露——合约悄悄拒绝了超额部分。",24),
("Eye Button = Permission","demo-08-decrypt-modal.png",1,"To see the balance, press the eye button. A decryption request must be signed by the wallet. Without the owner, numbers stay hidden.","想看余额，就点眼睛按钮。解密请求必须由钱包签名。没有所有者签名，数字始终隐藏。",25),
("Decrypted: 750","demo-09-decrypted.png",0,"After permission, the balance opens: 750. One thousand minus 250 — and the 900 attempt took nothing. The proof adds up.","授权后余额显示：750。1000 减去 250，而 900 的尝试没有扣走任何金额。账目完全对得上。",23),
("Auditable Activity","demo-10-activity.png",2,"Every activity is recorded with a transaction hash you can check on the explorer. Auditors can get selective access — transparent to those entitled, private to the public.","每笔活动都有交易哈希，可在浏览器中核查。审计员可获得选择性访问——对有权限者透明，对公众保密。",30),
("Your Payroll. Your Privacy.","demo-10-activity.png",0,"That's RitualPay by Vanilla. Confidential AI-agent payroll, verified onchain, ready to grow toward mainnet. Thanks for watching!","这就是 Vanilla 的 RitualPay。保密的 AI 智能体工资，链上可验证，准备迈向主网。感谢观看！",25),
]
weights=[s[5] for s in scenes]; tw=sum(weights)
bounds=[]; t=INTRO
for w in weights:
    d=NARR*w/tw; bounds.append((t,t+d)); t+=d

# presenter poses: crop thirds, magenta key
sheet=Image.open(os.path.join(ROOT,'assets/media-generation-create-a-clean-3-pose-presente-0-22c70d52-786a-42ee-b351-86b812921e50.webp')).convert('RGB')
poses=[]
for i,(x0,x1) in enumerate([(0,682),(725,1295),(1365,2048)]):
    crop=sheet.crop((x0,0,x1,sheet.height)).convert('RGBA')
    px=crop.load()
    for y in range(crop.height):
        for x in range(crop.width):
            r,g,b,a=px[x,y]
            if r>140 and b>110 and g<130 and r-g>70 and b-g>50:
                px[x,y]=(r,g,b,0)
            elif r>90 and b>70 and r-g>40 and b-g>25:
                px[x,y]=(r,g,b,0)
    alpha=crop.split()[3].filter(ImageFilter.MinFilter(5))
    crop.putalpha(alpha)
    bbox=crop.getbbox(); crop=crop.crop(bbox)
    crop.thumbnail((340,470))
    poses.append(crop)
    crop.save(os.path.join(ROOT,f'assets/pose{i}.png'))

def wrap(draw,text,font,maxw):
    lines=[]; cur=''
    for word in text.split():
        trial=(cur+' '+word).strip()
        if draw.textlength(trial,font=font)<=maxw: cur=trial
        else: lines.append(cur); cur=word
    if cur: lines.append(cur)
    return lines

def base_slide(idx):
    title,shot,pose,en,zh,_=scenes[idx]
    img=Image.new('RGB',(W,H),(10,10,12)); d=ImageDraw.Draw(img,'RGBA')
    for y in range(H):
        c=int(18+30*(1-y/H)); d.line([(0,y),(W,y)],fill=(c,c-4,4))
    d.ellipse([900,-260,1450,290],outline=(255,210,0,90),width=3)
    d.ellipse([980,-180,1370,210],outline=(255,210,0,50),width=2)
    # header
    d.rounded_rectangle([36,28,300,74],23,fill=(255,210,0))
    d.text((58,38),'RitualPay',font=F(FONT,28),fill=(0,0,0))
    d.text((320,42),'CONFIDENTIAL AI-AGENT PAYROLL',font=F(FONT,17),fill=(255,220,80))
    d.text((450,92),title,font=F(FONT,40),fill=(255,255,255))
    d.rectangle([452,146,564,152],fill=(255,210,0))
    # screenshot panel right
    sp=Image.open(os.path.join(SHOTS,shot)).convert('RGB')
    sp.thumbnail((790,405))
    x,y=450,162
    d.rounded_rectangle([x-8,y-8,x+sp.width+8,y+sp.height+8],18,fill=(255,210,0))
    img.paste(sp,(x,y))
    # progress
    d.rounded_rectangle([36,690,1244,698],4,fill=(60,60,60))
    d.rounded_rectangle([36,690,36+1208*(idx+1)/len(scenes),698],4,fill=(255,210,0))
    return img

bases=[base_slide(i) for i in range(len(scenes))]

def subtitle(img,idx):
    d=ImageDraw.Draw(img,'RGBA')
    d.rectangle([0,596,W,688],fill=(0,0,0,205))
    en,zh=scenes[idx][3],scenes[idx][4]
    lines=wrap(d,en,F(FONT,25),1180)[:2]
    y=600
    for ln in lines:
        w=d.textlength(ln,font=F(FONT,25)); d.text(((W-w)/2,y),ln,font=F(FONT,25),fill=(255,255,255)); y+=29
    # zh single line, shrink if needed
    size=22
    while d.textlength(zh,font=F(CJK,size))>1180 and size>15: size-=1
    w=d.textlength(zh,font=F(CJK,size)); d.text(((W-w)/2,660),zh,font=F(CJK,size),fill=(255,220,80))
    return img

# render frames pipe
cmd=['ffmpeg','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','20','-preset','medium',os.path.join(ROOT,'video-silent.mp4')]
proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=subprocess.DEVNULL)
n=int(TOTAL*FPS)
for fi in range(n):
    t=fi/FPS
    idx=0
    for i,(a,b) in enumerate(bounds):
        if t>=a: idx=i
    img=bases[idx].copy()
    pose=poses[scenes[idx][2]]
    # presenter: slide-in at scene start, gentle lean (feet planted, no ghost bob)
    a,b=bounds[idx]; local=t-a
    slide=min(1,local/0.6); ease=1-(1-slide)**3
    x=int(-200+225*ease)
    lean=math.sin(t*1.6)*1.2
    p=pose.rotate(lean,resample=Image.BICUBIC,expand=True)
    img.paste(p,(x,596-p.height),p)
    img=subtitle(img,idx)
    proc.stdin.write(img.tobytes())
proc.stdin.close(); proc.wait()
print('silent done',proc.returncode)
# SRT EN+ZH
def ts(s):
    h=int(s//3600); m=int(s%3600//60); sec=s%60
    return f'{h:02d}:{m:02d}:{sec:06.3f}'.replace('.',',')
with open(os.path.join(ROOT,'subtitles-en-zh.srt'),'w') as f:
    for i,(a,b) in enumerate(bounds):
        f.write(f'{i+1}\n{ts(a)} --> {ts(b)}\n{scenes[i][3]}\n{scenes[i][4]}\n\n')
print(json.dumps(bounds))
