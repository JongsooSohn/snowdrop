import {fail} from './validation.mjs';

// The album path receives the first 4 MiB here, before putting any image in storage.
function dimensions(b,type){
  if(type==='image/png'&&b.length>=24&&b.toString('hex',0,8)==='89504e470d0a1a0a'&&b.toString('ascii',12,16)==='IHDR')
    return [b.readUInt32BE(16),b.readUInt32BE(20)];
  if(type==='image/gif'&&b.length>=10&&/^GIF8[79]a$/.test(b.toString('latin1',0,6)))
    return [b.readUInt16LE(6),b.readUInt16LE(8)];
  if(type==='image/webp'&&b.length>=30&&b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP'){
    switch(b.toString('latin1',12,16)){
      case 'VP8X':return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)];
      case 'VP8L':{
        if(b[20]!==0x2f)return;
        const size=b.readUInt32LE(21);
        return [1+(size&16383),1+((size>>>14)&16383)];
      }
      case 'VP8 ':
        if(b.toString('hex',23,26)==='9d012a')return [b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383];
    }
  }
  if(type!=='image/jpeg'||b[0]!==255||b[1]!==216)return;
  // Skip EXIF, ICC and other marker segments until the start of frame.
  let i=2;
  while(i<b.length&&b[i]===255){
    while(b[i]===255)i++;
    const marker=b[i++];
    if(marker===0xda||marker===0xd9||i+2>b.length)return;
    if(marker===1||(marker>=0xd0&&marker<=0xd7))continue;
    const length=b.readUInt16BE(i);
    if(length<2||i+length>b.length)return;
    if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&length>=8)
      return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)];
    i+=length;
  }
}

export function checkImage(bytes,mime){
  const [width,height]=dimensions(bytes,mime)??[];
  if(!width||!height)fail(400,'사진 크기와 형식을 확인해 주세요.');
  if(Math.max(width,height)>1080)fail(413,'사진은 긴 변이 1080px 이하여야 합니다. 새로고침 후 다시 첨부해 주세요.');
}
