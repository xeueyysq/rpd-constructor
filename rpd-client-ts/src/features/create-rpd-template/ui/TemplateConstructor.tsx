import { TemplateConstructorType } from "@entities/template";
import { Alert, Box, Button, Tooltip, Typography } from "@mui/material";
import { internalAccessHint, useInternalAccess } from "@entities/auth";
import { axiosBase } from "@shared/api";
import { useStore } from "@shared/hooks";
import { showErrorMessage, showSuccessMessage } from "@shared/lib";
import { Loader } from "@shared/ui";
import { AxiosError, isAxiosError } from "axios";
import { FC, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { templateDataTitles } from "../model/templateDataTitles.ts";
import { RedirectPath } from "@shared/enums.ts";
import { motion } from "framer-motion";

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <Button sx={{ mr: 1 }} variant="outlined" onClick={onClick}>
      Назад
    </Button>
  );
}

export const TemplateConstructor: FC<TemplateConstructorType> = ({
  setChoise,
}) => {
  const selectedTemplateData = useStore.getState().selectedTemplateData;
  const { setComplectId, complectId } = useStore();
  const [createComplectStatus, setCreateComplectStatus] =
    useState<string>("pending");
  const [isFindComplect, setIsFindComplect] = useState<boolean | undefined>(
    undefined
  );
  const navigate = useNavigate();
  const internalAccess = useInternalAccess();

  const createRpdComplect = async () => {
    if (!internalAccess) return;
    try {
      setCreateComplectStatus("loading");
      const response = await axiosBase.post("internal/create_rpd_complect", {
        data: selectedTemplateData,
      });
      setComplectId(response.data);
      setCreateComplectStatus("success");
      showSuccessMessage("Комплект РПД создан успешно");
    } catch (error) {
      if (isAxiosError(error)) {
        if (error.response?.status === 403) {
          showErrorMessage(error.response.data?.error || internalAccessHint);
          setCreateComplectStatus("pending");
          return;
        }
        if ((error as AxiosError).status === 422) {
          setCreateComplectStatus("warning");
          return;
        }
        showErrorMessage("Ошибка при создании комплекта РПД");
      } else {
        showErrorMessage("Неизвестная ошибка");
      }
      setCreateComplectStatus("error");
      console.error(error);
    }
  };

  const fetchData = useCallback(async () => {
    try {
      const response = await axiosBase.post("find_rpd_complect", {
        data: selectedTemplateData,
      });
      if (response.data === "NotFound") {
        setIsFindComplect(false);
        setCreateComplectStatus("pending");
      } else {
        setIsFindComplect(true);
        setComplectId(response.data.id);
      }
    } catch (error) {
      showErrorMessage("Ошибка поиска комплекта");
      console.error(error);
    }
  }, [selectedTemplateData, setComplectId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <>
      <Typography sx={{ py: 2, fontSize: "18px", fontWeight: "600" }}>
        Выбранные данные:
      </Typography>
      {Object.entries(selectedTemplateData).map(([key, value]) => (
        <Box sx={{ pl: "40px" }} key={key}>
          <Typography component="span" sx={{ fontWeight: "600" }}>
            {templateDataTitles[key]}:{" "}
          </Typography>
          {value ? value : "Данные не найдены"}
        </Box>
      ))}
      {isFindComplect === undefined ? (
        <Loader />
      ) : (
        <>
          {!isFindComplect ? (
            <Box sx={{ py: 2 }}>
              {createComplectStatus === "pending" && (
                <Box>
                  <Typography sx={{ pb: 2 }} color={"warning"}>
                    Пожалуйста, проверьте данные комплекта РПД
                  </Typography>
                  <BackButton onClick={() => setChoise("selectData")} />
                  <Tooltip title={internalAccess ? "" : internalAccessHint}>
                    <span>
                      <Button
                        variant="contained"
                        onClick={createRpdComplect}
                        disabled={!internalAccess}
                      >
                        Создать комплект
                      </Button>
                    </span>
                  </Tooltip>
                </Box>
              )}
              {createComplectStatus === "loading" && (
                <Box sx={{ pt: 1, display: "flex" }}>
                  <motion.div
                    animate={{ opacity: [1, 0.3, 1] }}
                    transition={{
                      duration: 1.5,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  >
                    <Typography sx={{ px: 1, color: "text.secondary" }}>
                      Идет поиск комплекта РПД. Это может занять какое-то время
                    </Typography>
                  </motion.div>
                </Box>
              )}
              {createComplectStatus === "warning" && (
                <Alert severity="warning">
                  По заданному комплекту нет данных
                </Alert>
              )}
              {createComplectStatus === "error" && (
                <Alert severity="error">Сервис 1С временно недоступен</Alert>
              )}
              {createComplectStatus === "success" && (
                <Box>
                  <Typography sx={{ pb: 2 }}>
                    Комплект РПД создан успешно. Перейти к редактированию?
                  </Typography>
                  <BackButton onClick={() => setChoise("selectData")} />
                  <Button
                    variant="contained"
                    onClick={() =>
                      navigate(`${RedirectPath.COMPLECTS}/${complectId}`)
                    }
                  >
                    Перейти
                  </Button>
                </Box>
              )}
            </Box>
          ) : (
            <Typography sx={{ fontWeight: "bold", py: 2 }} color={"success"}>
              Комплект РПД успешно найден
            </Typography>
          )}
        </>
      )}
      <Box sx={{ display: "flex", gap: 3 }}>
        {isFindComplect && (
          <Box>
            <BackButton onClick={() => setChoise("selectData")} />
            <Button
              variant="contained"
              onClick={() =>
                navigate(`${RedirectPath.COMPLECTS}/${complectId}`)
              }
            >
              Перейти к редактированию
            </Button>
          </Box>
        )}
      </Box>
    </>
  );
};
