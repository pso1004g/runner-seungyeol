// --- 글로벌 설정 및 변수 ---
const STAGE_GOAL = 500; // 목표 거리 (500m)
let isPlaying = false;
let isGameOver = false;
let isMuted = false;

// 게임 플레이 세션 변수
let distance = 0;
let startTime = null;
let gameFrame = 0;
let animationId = null;

// 플레이어 물리 설정
let playerY = 0;
let playerVelocityY = 0;
let isJumping = false;
const gravity = 0.65;
const jumpStrength = -13.5;

// 장애물 및 환경 변수
let obstacles = [];
let obstacleSpeed = 6.5;
let lastObstacleSpawnFrame = 0;
const obstacleNames = ["업무 폭탄", "보고서", "민원 폭주", "끝없는 결재", "야근"];

// 오디오 컨텍스트
let audioCtx = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

// --- 오디오 효과음 신디사이저 ---
function playSound(type) {
    if (isMuted) return;
    initAudio();
    
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    switch (type) {
        case 'jump':
            // 뿅! 하고 튀어오르는 레트로 사운드 (피치 상승)
            osc.type = 'sine';
            osc.frequency.setValueAtTime(180, now);
            osc.frequency.exponentialRampToValueAtTime(700, now + 0.15);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
            osc.start(now);
            osc.stop(now + 0.2);
            break;
            
        case 'hit':
            // 쿵! 부딪히는 둔탁한 소음형 사운드 (저음 급하강)
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(150, now);
            osc.frequency.linearRampToValueAtTime(10, now + 0.3);
            gain.gain.setValueAtTime(0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
            osc.start(now);
            osc.stop(now + 0.4);
            break;
            
        case 'win':
            // 화려한 상봉 오르골 사운드 (C5 - E5 - G5 - C6)
            const notes = [523.25, 659.25, 783.99, 1046.50];
            notes.forEach((freq, index) => {
                const noteOsc = audioCtx.createOscillator();
                const noteGain = audioCtx.createGain();
                noteOsc.connect(noteGain);
                noteGain.connect(audioCtx.destination);
                
                noteOsc.type = 'sine';
                noteOsc.frequency.setValueAtTime(freq, now + index * 0.1);
                noteGain.gain.setValueAtTime(0.15, now + index * 0.1);
                noteGain.gain.exponentialRampToValueAtTime(0.001, now + index * 0.1 + 0.35);
                
                noteOsc.start(now + index * 0.1);
                noteOsc.stop(now + index * 0.1 + 0.4);
            });
            break;
            
        case 'start':
            // 인트로 스타트 사운드
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(330, now);
            osc.frequency.exponentialRampToValueAtTime(660, now + 0.2);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.start(now);
            osc.stop(now + 0.3);
            break;
    }
}

// --- DOM 요소 캐싱 ---
const stage = document.getElementById('game-stage');
const floorGrid = document.getElementById('floor-grid');
const player = document.getElementById('player');
const targetNpc = document.getElementById('target-npc');
const distanceVal = document.getElementById('distance-val');

// --- 패럴랙스 구름 배경 빌더 ---
function createClouds() {
    // 기존 구름 제거
    document.querySelectorAll('.cloud-bg').forEach(c => c.remove());
    
    // 3개 레이어 구름 생성
    for (let i = 0; i < 3; i++) {
        const cloud = document.createElement('div');
        cloud.className = 'cloud-bg';
        cloud.style.width = `${Math.random() * 80 + 80}px`;
        cloud.style.height = `${Math.random() * 30 + 20}px`;
        cloud.style.top = `${Math.random() * 80 + 30}px`;
        cloud.style.left = `${Math.random() * window.innerWidth}px`;
        // 패럴랙스용 스크롤 속도
        cloud.dataset.speed = (i + 1) * 0.35;
        stage.appendChild(cloud);
    }
}

function updateClouds() {
    document.querySelectorAll('.cloud-bg').forEach(cloud => {
        let left = parseFloat(cloud.style.left);
        const speed = parseFloat(cloud.dataset.speed);
        
        left -= speed;
        if (left < -160) {
            left = stage.clientWidth;
        }
        cloud.style.left = `${left}px`;
    });
}

// --- 먼지 입자 (Dust Particles) 효과 ---
function createDust() {
    if (isJumping || Math.random() > 0.3) return;
    
    const dust = document.createElement('div');
    dust.className = 'dust-particle';
    
    const size = Math.random() * 6 + 4;
    dust.style.width = `${size}px`;
    dust.style.height = `${size}px`;
    dust.style.left = `80px`; // 플레이어 뒷발 부근
    dust.style.bottom = `${Math.random() * 5}px`;
    
    stage.appendChild(dust);
    setTimeout(() => dust.remove(), 500);
}

// --- 장애물 관리 로직 ---
function spawnObstacle() {
    // 최소 간격을 대폭 좁히고 거리 증가에 따라 더 촘촘히 스폰되도록 수정 (초반 70프레임 -> 엔딩 시점 약 32프레임 간격)
    const minInterval = 70 - Math.min(38, distance * 0.08); 
    if (gameFrame - lastObstacleSpawnFrame < minInterval) return;
    
    // 스폰 확률을 기존 2%에서 6.5%로 상향하여 장애물 배치 밀도를 훨씬 높임
    if (Math.random() > 0.065) return;
    
    const obsName = obstacleNames[Math.floor(Math.random() * obstacleNames.length)];
    const obs = document.createElement('div');
    obs.className = 'obstacle';
    obs.innerHTML = `<span class="obstacle-label">${obsName}</span>`;
    obs.style.left = `${stage.clientWidth}px`;
    
    stage.appendChild(obs);
    
    obstacles.push({
        element: obs,
        left: stage.clientWidth,
        width: 45,
        height: 48
    });
    
    lastObstacleSpawnFrame = gameFrame;
}

function updateObstacles() {
    for (let i = obstacles.length - 1; i >= 0; i--) {
        const obs = obstacles[i];
        obs.left -= obstacleSpeed;
        obs.element.style.left = `${obs.left}px`;
        
        // 화면을 완전히 벗어나면 소멸
        if (obs.left < -60) {
            obs.element.remove();
            obstacles.splice(i, 1);
        }
    }
}

// --- 점프 트리거 ---
function triggerJump() {
    if (!isPlaying || isGameOver || isJumping) return;
    
    isJumping = true;
    playerVelocityY = jumpStrength;
    player.classList.remove('running');
    player.classList.add('jumping');
    playSound('jump');
}

// --- 메인 물리/렌더링 루프 ---
function updateGame() {
    if (!isPlaying) return;
    
    gameFrame++;
    
    // 1. 플레이어 중력 물리 연산
    playerY += playerVelocityY;
    playerVelocityY += gravity;
    
    if (playerY >= 0) {
        playerY = 0;
        playerVelocityY = 0;
        if (isJumping) {
            isJumping = false;
            player.classList.remove('jumping');
            player.classList.add('running');
        }
    }
    
    player.style.bottom = `${-playerY}px`;
    
    // 2. 거리 증가 및 점수 갱신
    if (!isGameOver) {
        // 프레임당 약 0.2m 증가
        distance += 0.22;
        distanceVal.innerText = Math.floor(distance);
        
        // 점진적 속도 증가 (기본 6.5에서 시작해 500m 지점에서 최대 12.5까지 증가)
        obstacleSpeed = 6.5 + (distance * 0.012);
        
        // 바닥 그리드 스크롤 애니메이션 속도를 게임 속도에 동조화 (속도가 빠를수록 애니메이션 주기 단축)
        floorGrid.style.animationDuration = `${6.5 / obstacleSpeed}s`;
        
        // 장애물 스폰 및 연산
        spawnObstacle();
        updateObstacles();
        createDust();
        
        // 500m 달성 시 엔딩 시퀀스로 진입
        if (distance >= STAGE_GOAL) {
            distance = STAGE_GOAL;
            distanceVal.innerText = STAGE_GOAL;
            startEndingSequence();
        }
    }
    
    // 3. 충돌 검사
    if (!isGameOver && checkCollisions()) {
        gameOver();
        return; // 루프 중단
    }
    
    // 4. 구름/바닥 이동
    updateClouds();
    
    animationId = requestAnimationFrame(updateGame);
}

// --- AABB 정밀 충돌 검출 ---
function checkCollisions() {
    const playerBox = {
        left: 76,  // 수트 몸체(가운데)의 정밀 영역에 맞춤
        right: 104,
        bottom: -playerY,
        top: -playerY + 60
    };
    
    for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        
        const obsBox = {
            left: obs.left + 5,
            right: obs.left + obs.width - 5,
            bottom: 0,
            top: obs.height
        };
        
        // x축 오버랩 검사 && y축 오버랩 검사
        if (playerBox.right > obsBox.left &&
            playerBox.left < obsBox.right &&
            playerBox.top > obsBox.bottom &&
            playerBox.bottom < obsBox.top) {
            return true; // 충돌 발생
        }
    }
    return false;
}

// --- 500m 상봉 엔딩 시퀀스 ---
function startEndingSequence() {
    isGameOver = true;
    
    // 남아있는 장애물 페이드아웃 후 삭제
    obstacles.forEach(obs => {
        obs.element.style.transition = 'opacity 0.4s';
        obs.element.style.opacity = '0';
        setTimeout(() => obs.element.remove(), 400);
    });
    obstacles = [];
    
    // 바닥 스크롤 멈추기
    floorGrid.style.animationPlayState = 'paused';
    
    // 채승연 계장님 스폰 및 등장
    targetNpc.style.display = 'block';
    targetNpc.style.left = `${stage.clientWidth}px`;
    
    let npcPos = stage.clientWidth;
    
    // 채승연 계장님이 박승열 계장님 앞으로 걸어오는 연출
    const npcWalkInterval = setInterval(() => {
        npcPos -= 3.5;
        targetNpc.style.left = `${npcPos}px`;
        
        // 조우 완료 지점 (플레이어 옆 130px 부근)
        if (npcPos <= 130) {
            clearInterval(npcWalkInterval);
            
            // 축하 효과음 및 애니메이션
            playSound('win');
            targetNpc.classList.add('celebrate');
            
            // 미팅 자리에서 파티클 대량 생성
            createCelebrateParticles(110, stage.clientHeight - 60);
            
            // 1.8초 뒤 결과창 전환
            setTimeout(() => {
                showGameClear();
            }, 1800);
        }
    }, 20);
}

// --- 게임 클리어 화면 연출 ---
function showGameClear() {
    isPlaying = false;
    cancelAnimationFrame(animationId);
    
    const clearTime = ((Date.now() - startTime) / 1000).toFixed(2);
    document.getElementById('clear-time-val').innerText = `${clearTime}초`;
    
    saveScore(parseFloat(clearTime));
    showScreen('success-screen');
}

// --- 게임 오버 처리 ---
function gameOver() {
    isPlaying = false;
    cancelAnimationFrame(animationId);
    playSound('hit');
    
    // 플레이어 튕겨나가는 모션 효과
    player.style.transform = 'rotate(80deg) scale(0.95)';
    player.classList.remove('running');
    
    setTimeout(() => {
        showScreen('fail-screen');
    }, 800);
}

// --- 상봉 폭죽 이펙트 ---
function createCelebrateParticles(x, y) {
    const colors = ['#ffe066', '#00ffd2', '#ffaf40', '#ff5252', '#ffffff'];
    for (let i = 0; i < 50; i++) {
        const p = document.createElement('div');
        p.className = 'particle';
        
        // style.css의 이펙트 클래스 재활용
        p.style.position = 'absolute';
        p.style.borderRadius = '50%';
        p.style.pointerEvents = 'none';
        p.style.zIndex = '99';
        
        const size = Math.random() * 8 + 4;
        p.style.width = `${size}px`;
        p.style.height = `${size}px`;
        p.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
        
        p.style.left = `${x}px`;
        p.style.bottom = `${y}px`;
        
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 180 + 60;
        const tx = Math.cos(angle) * speed;
        const ty = Math.sin(angle) * speed - 50; // 살짝 위쪽으로 분사 유도
        
        p.style.setProperty('--tx', `${tx}px`);
        p.style.setProperty('--ty', `${-ty}px`);
        p.style.animation = 'particleFly 1.2s cubic-bezier(0.1, 0.8, 0.3, 1) forwards';
        
        stage.appendChild(p);
        setTimeout(() => p.remove(), 1200);
    }
}

// --- 게임 엔진 기동 ---
function startGame() {
    initAudio();
    playSound('start');
    
    // 상태값 완전 초기화
    isPlaying = true;
    isGameOver = false;
    distance = 0;
    gameFrame = 0;
    obstacleSpeed = 6.5; // 속도 초기화
    floorGrid.style.animationDuration = '1s'; // 스크롤 속도 초기화
    obstacles.forEach(o => o.element.remove());
    obstacles = [];
    
    playerY = 0;
    playerVelocityY = 0;
    isJumping = false;
    
    player.className = 'running';
    player.style.transform = 'none';
    player.style.bottom = '0px';
    
    targetNpc.style.display = 'none';
    targetNpc.classList.remove('celebrate');
    
    floorGrid.style.animationPlayState = 'running';
    distanceVal.innerText = '0';
    
    startTime = Date.now();
    
    createClouds();
    showScreen('game-stage-screen');
    
    if (animationId) cancelAnimationFrame(animationId);
    animationId = requestAnimationFrame(updateGame);
}

// --- 화면 간 토글 ---
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(scr => scr.classList.remove('active'));
    document.getElementById('game-stage-screen').classList.remove('active');
    
    if (screenId === 'game-stage-screen') {
        document.getElementById('game-stage-screen').classList.add('active');
    } else {
        document.getElementById(screenId).classList.add('active');
    }
}

// --- 사운드 토글 ---
document.getElementById('sound-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    isMuted = !isMuted;
    const btn = document.getElementById('sound-btn');
    if (isMuted) {
        btn.innerText = '🔇';
        btn.style.opacity = '0.6';
    } else {
        btn.innerText = '🔊';
        btn.style.opacity = '1';
        playSound('start');
    }
});

// --- 점수 보관 및 랭킹 관리 ---
function saveScore(score) {
    let scores = JSON.parse(localStorage.getItem('runner_scores') || '[]');
    scores.push(score);
    scores.sort((a, b) => a - b);
    scores = scores.slice(0, 5);
    localStorage.setItem('runner_scores', JSON.stringify(scores));
    
    updateRankingsDisplay(score);
}

function updateRankingsDisplay(currentScore = null) {
    const scores = JSON.parse(localStorage.getItem('runner_scores') || '[]');
    const rankList = document.getElementById('rank-list');
    rankList.innerHTML = '';
    
    if (scores.length === 0) {
        rankList.innerHTML = `<div class="rank-item" style="justify-content: center; color: var(--text-muted);">아직 기록이 없습니다.</div>`;
        return;
    }
    
    scores.forEach((score, index) => {
        const item = document.createElement('div');
        item.className = 'rank-item';
        if (currentScore !== null && score === currentScore) {
            item.classList.add('highlight');
        }
        item.innerHTML = `
            <div>
                <span class="rank-index">#${index + 1}</span>
                <span>장흥 질주마</span>
            </div>
            <span class="rank-time">${score}초</span>
        `;
        rankList.appendChild(item);
    });
}

// --- 조작 이벤트 매핑 ---
// PC 스페이스바 점프
document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
        triggerJump();
    }
});

// 모바일 터치 / 클릭 점프
stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#hud') || e.target.closest('.icon-btn')) return;
    triggerJump();
});

// 시작/재시작 핸들러
document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);
document.getElementById('retry-btn').addEventListener('click', startGame);

document.getElementById('coupon-btn').addEventListener('click', () => {
    playSound('start');
    window.location.href = 'coupon.html';
});

// 초기화
window.addEventListener('DOMContentLoaded', () => {
    updateRankingsDisplay();
});
