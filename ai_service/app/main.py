from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.observability.logfire_setup import configure_logfire
from app.routes.decision import router as decision_router
from app.routes.demo import router as demo_router
from app.routes.health import router as health_router
from app.routes.predict import router as predict_router
from app.routes.recommend import router as recommend_router


app = FastAPI(title="PulseOps AI Service", version="0.1.0")

configure_logfire(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(demo_router, prefix="/ai")
app.include_router(predict_router, prefix="/ai")
app.include_router(recommend_router, prefix="/ai")
app.include_router(decision_router, prefix="/ai")
