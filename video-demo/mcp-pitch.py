from PIL import Image, ImageDraw, ImageFont
import os
W,H=1280,720
os.makedirs('mcp-frames',exist_ok=True)
F=lambda s,b=False: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if b else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',s)
M=lambda s: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',s)
scenes=[
 ("Human prompts. Agent pays.", ["Vanilla: \"Gajian tim hari ini bro\"","","AI agent -> RitualPay MCP server"],6),
 ("One tool call. Encrypted payday.", ["ritualpay_multi_pay([","  { agent: AGENT-01, amount: encrypted },","  { agent: TESTER,   amount: encrypted }","])","","Cap enforced on-chain. Over-cap settles 0."],7),
 ("Proven on BSC testnet", ["tx 0x46606a3d...e5fe  status 1","paymentCount 3 -> 5","","Salaries encrypted. One transaction.","RitualPay - confidential AI-agent payroll"],7),
]
n=0
for title,lines,secs in scenes:
    for f in range(secs*12):
        img=Image.new('RGB',(W,H),(10,10,12)); d=ImageDraw.Draw(img)
        d.rectangle([0,0,W,10],fill=(240,185,11))
        d.text((70,80),title,font=F(52,True),fill=(240,185,11))
        y=210
        for ln in lines:
            d.text((70,y),ln,font=M(30),fill=(235,235,235)); y+=52
        d.text((70,H-70),'ritualpay.vercel.app  ·  github.com/Vanialla22/ritualpay',font=F(24),fill=(160,160,160))
        img.save(f'mcp-frames/{n:04d}.png'); n+=1
print(n,'frames')
