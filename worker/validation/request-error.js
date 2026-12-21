export const invalid = '개체 정보와 사진을 확인해 주세요.';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
