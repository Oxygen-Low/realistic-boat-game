import {clamp, type Voyage} from './voyage'
const tracks=['day','night','storm','deep','water','rain','engine','galley','reel','breath'] as const
type Track=typeof tracks[number]
type Source={gain:GainNode,source:AudioBufferSourceNode,pan:StereoPannerNode}
export class Soundscape {
  ctx?:AudioContext
  effects=.76
  music=.45
  clips=new Map<string,AudioBuffer>()
  loops=new Map<Track,Source>()
  private filter!:BiquadFilterNode
  private noise!:AudioBuffer
  private init(){
    const c=this.ctx=new AudioContext()
    this.filter=c.createBiquadFilter()
    this.filter.type='lowpass';this.filter.frequency.value=18500
    const limiter=c.createDynamicsCompressor()
    this.filter.connect(limiter).connect(c.destination)
    this.noise=c.createBuffer(1,c.sampleRate,c.sampleRate)
    const data=this.noise.getChannelData(0)
    for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
    for(const title of [...tracks,'splash','chop','step'] as const){
      fetch('/audio/'+title+'.mp3').then(r=>r.arrayBuffer()).then(buf=>c.decodeAudioData(buf)).then(buf=>{
        this.clips.set(title,buf)
        if(title==='step'||title==='chop'||title==='splash')return
        const source=c.createBufferSource(),gain=c.createGain(),pan=c.createStereoPanner()
        source.buffer=buf;source.loop=true;gain.gain.value=0
        source.connect(gain).connect(pan).connect(this.filter)
        source.start()
        this.loops.set(title,{source,gain,pan})
      }).catch(e=>console.warn('Sound loading failed',title,e))
    }
  }
  resume(){if(!this.ctx)this.init();void this.ctx?.resume()}
  pause(){void this.ctx?.suspend()}
  cue(name:string,volume=.6,position=0){
    const c=this.ctx;if(!c)return
    const src=c.createBufferSource(),g=c.createGain(),pan=c.createStereoPanner()
    pan.pan.value=clamp(position,-1,1)
    const clip=this.clips.get(name)
    const t=c.currentTime
    if(clip){
      src.buffer=clip
      src.playbackRate.value=.92+Math.random()*.14
      g.gain.value=this.effects*volume
      src.connect(g)
    }else{
      // Short resonances and filtered transients for moving hardware and small props.
      const [freq,decay,q]=({switch:[2400,.06,4],door:[520,.45,1.6],hatch:[209,.78,5],grab:[700,.17,2],plate:[3800,.19,16],rinse:[3400,.99,.6],pump:[580,.33,2],cast:[1100,.36,.9],bite:[5200,.16,15],snap:[2900,.15,2],salt:[4900,.25,.8],sip:[370,.38,1]} as Record<string,number[]>)[name]??[310,.22,2]
      const f=c.createBiquadFilter();f.type='bandpass';f.frequency.value=freq;f.Q.value=q
      src.buffer=this.noise;src.connect(f).connect(g)
      g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(volume*this.effects,t+.012);g.gain.exponentialRampToValueAtTime(.001,t+decay)
      if(name==='pump'){
        // The check valve clicks shut, followed by water trickling out.
        f.frequency.setValueAtTime(freq,t)
        f.frequency.exponentialRampToValueAtTime(3100,t+.21)
        g.gain.setValueAtTime(.06*volume*this.effects,t+.042)
        g.gain.linearRampToValueAtTime(.21*volume*this.effects,t+.12)
      }
      if(name==='hatch'){
        const metal=c.createBiquadFilter(),strike=c.createGain()
        metal.type='bandpass';metal.frequency.value=1510;metal.Q.value=12
        src.connect(metal).connect(strike).connect(pan)
        strike.gain.setValueAtTime(0,t)
        for(const d of [.045,.166,.235]){
          strike.gain.setValueAtTime(0,t+d)
          strike.gain.linearRampToValueAtTime(volume*this.effects*.55,t+d+.003)
          strike.gain.exponentialRampToValueAtTime(.0001,t+d+.067)
        }
      }
    }
    g.connect(pan).connect(this.filter);src.start(t)
  }
  mix(s:Voyage,rain:number,inside:boolean,reel:boolean){
    const c=this.ctx;if(!c)return
    const submerged=s.swim&&s.depth>.16, now=c.currentTime
    const night=s.hour>18.9||s.hour<6
    const bell=s.bell.aboard,winch=clamp(Math.abs(s.bell.velocity)/5)
    const track=submerged||bell?'deep':rain>.55?'storm':night?'night':'day'
    const outside=bell?.059*Math.exp(-s.bell.depth*.085):inside?.38:1
    const activity=s.time%152
    const k=s.kitchen
    const kitchenDist=s.swim?22:Math.hypot(s.player.x+1.8,s.player.z-1,s.player.y-1.45)
    const fx:Record<string,number>={
      water:outside*(4.8+Math.abs(s.speed)*.35),rain:rain*outside*1.44,
      engine:bell?.041+.109*winch:s.engine?(.32+Math.abs(s.throttle)*.22)*(inside?.63:1):0,
      galley:!bell&&k.step>=12&&k.step<=16?clamp((k.temperature-68)/132)*1.09/Math.max(1,kitchenDist):0,
      reel:bell?.16*winch:reel?1.18:0,breath:submerged&&s.gear&&s.tank>0?1.1:0
    }
    for(const [name,a] of this.loops){
      const score=!(name in fx)
      const level=name==='deep'?.27:name==='storm'?2.25:name==='night'?.91:.52
      const volume=score?(name===track&&(activity<96||submerged||bell)?this.music*level:0):fx[name]*this.effects
      a.gain.gain.setTargetAtTime(volume,now,score?1.85:.12)
      if(name==='engine')a.source.playbackRate.setTargetAtTime(bell?.44+winch*.14+Math.abs(s.bell.velocity)*.006:.82+Math.abs(s.throttle)*.65,now,.45)
      if(name==='reel')a.source.playbackRate.setTargetAtTime(bell?.43+.007*Math.abs(s.bell.velocity):1,now,.24)
      if(name==='engine')a.pan.pan.setTargetAtTime(Math.sin(Math.atan2(-s.player.x,-7-s.player.z)-s.player.yaw)*.74,now,.2)
      if(name==='galley')a.pan.pan.setTargetAtTime(clamp(Math.sin(Math.atan2(-1.8-s.player.x,1-s.player.z)-s.player.yaw),-.9,.9),now,.13)
    }
    this.filter.frequency.setTargetAtTime(bell?3700:submerged?620:inside?9000:18500,now,.15)
  }
}
