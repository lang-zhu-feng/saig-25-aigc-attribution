"""全新自绘景观测试卡。预期值在调用识别前固定。"""
from pathlib import Path
import json, random, sys
from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

def draw(root):
    root.mkdir(parents=True,exist_ok=True)
    rng=random.Random(250719)
    labels={}
    titles=['AI 生成','AI 合成','由 AI 生成','人工智能生成','AI生成图片','人工智能合成',
            'AI 生成','AI 合成图片','AI Generated','AI生成',
            'AI 训练营','算法与设计','AI 生成技术讲座','AI海报展','智能课堂','AI Studio',
            '城市漫游','AI绘画课程','AI生成入门','冬日市集']
    for i,title in enumerate(titles):
        w,h=[(960,640),(720,960),(1240,760),(840,840)][i%4]
        bg,fg=[('#122e46','#fff2cf'),('#f4ecd9','#123349'),('#274a51','#f7f6eb')][i%3]
        img=Image.new('RGB',(w,h),bg)
        d=ImageDraw.Draw(img)
        d.ellipse((w*.56,h*.21,w*.76,h*.21+w*.20),fill='#f99456')
        for j,col in enumerate(('#558e92','#286478','#0f455b')):
            y=int(h*(.48+j*.11))
            d.polygon([(w*.07,h*.81),(w*.07,y),(w*.26,y-h*.13),(w*.47,y+h*.04),(w*.74,y-h*.10),(w*.93,y),(w*.93,h*.81)],fill=col)
        for j in range(6):
            x=w*(.26+.018*j)
            d.line((x,h*.74,x+w*(.2-j*.025),h*.74+2),fill='#ffc693',width=3)
        font=ImageFont.truetype('msyhbd.ttc' if i%2 else 'msyh.ttc',round(min(w,h)*(.039 if i==9 else .073)))
        x=22 if i%4<2 else w-22-d.textlength(title,font)
        y=22 if i%2 else h-font.size-18
        if i==6:x,y=w*.38,h*.46
        d.text((x,y),title,font=font,fill=fg,anchor='lt')
        name='%010x'%rng.getrandbits(40)+('.jpg' if i%3==1 else '.png')
        info=PngImagePlugin.PngInfo()
        info.add_text('Author','River Print Lab')
        img.save(root/name,pnginfo=info,quality=77)
        labels[name]=dict(title=title,expected=int(i<10),case=i)
    labels=dict(sorted(labels.items()))
    (root.parent/'预标注.json').write_text(json.dumps(labels,ensure_ascii=False,indent=2),encoding='utf8')
if __name__=='__main__':draw(Path(sys.argv[1]))
